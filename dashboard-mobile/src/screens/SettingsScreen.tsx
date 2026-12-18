import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert, Platform, TouchableOpacity, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { launchImageLibraryAsync, requestMediaLibraryPermissionsAsync } from 'expo-image-picker';
import { manipulateAsync, SaveFormat, type Action } from 'expo-image-manipulator';
import { Check, Database, Download, Palette, Upload, Info, RefreshCw, Trash2 } from 'lucide-react-native';
import { ScreenHeader, Card, Button, Input } from '../components/ui';
import { Theme } from '../constants/Theme';
import { BRAND_ACCENTS, BRAND_ACCENT_KEYS, BRAND_ACCENT_LABELS, type BrandAccent } from '../constants/brandColors';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { useOffline } from '../context/OfflineContext';
import { isOfflineDbAvailable } from '../services/offline/db';
import { clearOfflineData } from '../services/offline/repository';
import {
  describeCounts,
  exportServerBackup,
  importServerBackup,
  isBackupCancelled,
  pickBackupFile,
  type ServerBackup,
} from '../services/backup';

export default function SettingsScreen() {
  const navigation = useNavigation();
  const { user } = useAuth();
  const {
    online,
    syncing,
    pending,
    failed,
    lastSyncedAt,
    syncNow,
    refreshStatus,
    retryFailed,
  } = useOffline();
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);

  const offlineAvailable = isOfflineDbAvailable();
  const isAdmin = user?.role?.trim().toLowerCase() === 'admin';
  const canBackup = Platform.OS !== 'web';

  useFocusEffect(
    useCallback(() => {
      refreshStatus();
    }, [refreshStatus])
  );

  const { brandName, accent, brandLogo, version, saveBrand } = useBrand();
  const styles = useMemo(makeStyles, [version]);

  const [brandNameDraft, setBrandNameDraft] = useState(brandName);
  const [brandAccent, setBrandAccent] = useState<BrandAccent>(accent);
  const [brandLogoDraft, setBrandLogoDraft] = useState<string | null>(brandLogo);
  const [savingBrand, setSavingBrand] = useState(false);

  // Keep the prefill in sync when the profile arrives/changes (server refresh
  // often lands just after this screen mounts).
  useEffect(() => {
    setBrandNameDraft(brandName);
  }, [brandName]);
  useEffect(() => {
    setBrandAccent(accent);
  }, [accent]);
  useEffect(() => {
    setBrandLogoDraft(brandLogo);
  }, [brandLogo]);

  const handlePickLogo = async () => {
    try {
      const permission = await requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', 'Allow photo access to choose a brand logo.');
        return;
      }
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];

      // Downscale so the longest side is 512px (keeping aspect ratio) and
      // JPEG-encode — the upload stays tiny and well under the server's cap.
      const { width = 0, height = 0 } = asset;
      const actions: Action[] = [];
      if (width > 0 && height > 0 && Math.max(width, height) > 512) {
        const scale = 512 / Math.max(width, height);
        actions.push({
          resize: { width: Math.round(width * scale), height: Math.round(height * scale) },
        });
      }
      const manipulated = await manipulateAsync(asset.uri, actions, {
        compress: 0.8,
        format: SaveFormat.JPEG,
        base64: true,
      });
      if (!manipulated.base64) {
        Alert.alert('Logo not set', 'Could not read the selected photo. Please try another.');
        return;
      }
      setBrandLogoDraft(`data:image/jpeg;base64,${manipulated.base64}`);
    } catch (error) {
      Alert.alert('Logo not set', error instanceof Error ? error.message : 'Could not read the photo.');
    }
  };

  const handleSaveBrand = async () => {
    setSavingBrand(true);
    try {
      const synced = await saveBrand(
        { name: brandNameDraft, accent: brandAccent, logo: brandLogoDraft },
        { sync: true }
      );
      if (synced) {
        Alert.alert('Brand saved', 'Your brand name, color and logo were saved to the server.');
      } else {
        Alert.alert(
          'Saved on this device only',
          'The server could not be reached (or you are not allowed to change it). The brand still applies on this device.'
        );
      }
    } finally {
      setSavingBrand(false);
    }
  };

  const messageOf = (error: unknown) =>
    error instanceof Error ? error.message : 'Something went wrong';

  const handleSyncNow = async () => {
    try {
      await syncNow();
    } catch (error) {
      Alert.alert('Sync failed', messageOf(error));
    }
  };

  const handleRetryFailed = async () => {
    try {
      await retryFailed();
    } catch (error) {
      Alert.alert('Retry failed', messageOf(error));
    }
  };

  const handleExport = async () => {
    if (!user) return;
    setExporting(true);
    try {
      await exportServerBackup(user.id);
    } catch (error) {
      Alert.alert('Export failed', messageOf(error));
    } finally {
      setExporting(false);
    }
  };

  const performImport = async (backup: ServerBackup, userId: number) => {
    setImporting(true);
    try {
      const counts = await importServerBackup(userId, backup);
      // Wipe the local mirror and outbox first so stale queued changes can
      // never replay onto the freshly restored database, then pull it fresh.
      if (isOfflineDbAvailable()) {
        await clearOfflineData().catch(() => undefined);
      }
      await syncNow().catch(() => undefined);
      const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
      Alert.alert(
        'Backup restored',
        `Server data replaced with ${total} records. Local cache resynced.`
      );
    } catch (error) {
      Alert.alert('Import failed', messageOf(error));
    } finally {
      setImporting(false);
    }
  };

  const handleImport = async () => {
    if (!user) return;
    try {
      const { backup, counts } = await pickBackupFile();
      Alert.alert(
        'Replace all server data?',
        `${counts.total} records in this backup will replace every current row on the server:\n\n${describeCounts(
          counts.counts
        )}\n\nThis cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace & restore',
            style: 'destructive',
            onPress: () => performImport(backup, user.id),
          },
        ]
      );
    } catch (error) {
      if (isBackupCancelled(error)) return;
      Alert.alert('Import failed', messageOf(error));
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader title="Settings" />

        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIcon}>
              <RefreshCw size={18} color={Theme.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Sync Status</Text>
              <Text style={styles.sectionSubtitle}>
                Offline changes queue on this device and sync automatically
                when you reconnect.
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          {offlineAvailable ? (
            <View>
              <View style={styles.accountRow}>
                <Text style={styles.accountLabel}>Connection</Text>
                <View style={styles.connectionValue}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: online ? '#16a34a' : '#dc2626' },
                    ]}
                  />
                </View>
              </View>
              <View style={styles.accountRow}>
                <Text style={styles.accountLabel}>Pending changes</Text>
                <Text style={styles.accountValue}>{String(pending)}</Text>
              </View>
              <View style={styles.accountRow}>
                <Text style={styles.accountLabel}>Failed changes</Text>
                <Text
                  style={[
                    styles.accountValue,
                    failed > 0 ? { color: '#dc2626' } : undefined,
                  ]}
                >
                  {String(failed)}
                </Text>
              </View>
              <View style={styles.accountRow}>
                <Text style={styles.accountLabel}>Last synced</Text>
                <Text style={styles.accountValue}>
                  {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : '—'}
                </Text>
              </View>

              <Button
                onPress={handleSyncNow}
                disabled={!online || syncing}
                loading={syncing}
                style={styles.actionButton}
              >
                Sync now
              </Button>
              {failed > 0 ? (
                <Button
                  onPress={handleRetryFailed}
                  variant="outline"
                  disabled={!online || syncing}
                  loading={syncing}
                  style={styles.actionButton}
                >
                  Retry {failed} failed change{failed === 1 ? '' : 's'}
                </Button>
              ) : null}
              {!online ? (
                <Text style={styles.helperText}>
                  Reconnect to sync queued changes.
                </Text>
              ) : null}
            </View>
          ) : (
            <Text style={styles.helperText}>
              Offline sync is not available on this platform. Use the mobile
              app for offline access.
            </Text>
          )}
        </Card>

        {isAdmin && canBackup ? (
          <Card style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionIcon}>
                <Database size={18} color={Theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Offline Sync</Text>
                <Text style={styles.sectionSubtitle}>
                  Export app data to JSON or restore from a backup file when the network,
                  app, or database fails.
                </Text>
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.actionRow}>
              <View style={styles.actionIcon}>
                <Download size={16} color={Theme.foreground} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>Export all data</Text>
                <Text style={styles.actionDescription}>
                  Download a JSON backup of branches, users, items, events, schedules,
                  performance, and notifications, then share it to Files, Drive, or chat.
                </Text>
              </View>
            </View>
            <Button
              onPress={handleExport}
              disabled={exporting || !online}
              loading={exporting}
              style={styles.actionButton}
            >
              Export to JSON
            </Button>

            <View style={styles.divider} />

            <View style={styles.actionRow}>
              <View style={styles.actionIcon}>
                <Upload size={16} color={Theme.foreground} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>Import from file</Text>
                <Text style={styles.actionDescription}>
                  Pick a previously exported JSON backup and replace server data with it.
                  Use only when recovering after data loss.
                </Text>
              </View>
            </View>
            <Button
              onPress={handleImport}
              variant="outline"
              disabled={importing || !online}
              loading={importing}
              style={styles.actionButton}
            >
              Import JSON backup
            </Button>

            <View style={styles.notice}>
              <Info size={14} color={Theme.mutedForeground} style={{ marginTop: 2 }} />
              <Text style={styles.noticeText}>
                Backups may include sensitive data such as password hashes. Share only with
                trusted destinations. Import replaces all data for your brand on the server.
              </Text>
            </View>
          </Card>
        ) : null}

        {isAdmin ? (
          <Card style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionIcon}>
                <Palette size={18} color={Theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Brand</Text>
                <Text style={styles.sectionSubtitle}>
                  Display name, accent color and logo used across the app.
                </Text>
              </View>
            </View>

            <View style={styles.divider} />

            <Text style={styles.inputLabel}>Display name</Text>
            <Input
              value={brandNameDraft}
              onChangeText={setBrandNameDraft}
              placeholder="e.g. Acme Retail"
              autoCapitalize="words"
            />

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>Logo</Text>
            <View style={styles.logoRow}>
              <View style={styles.logoPreview}>
                {brandLogoDraft ? (
                  <Image source={{ uri: brandLogoDraft }} style={styles.logoImage} resizeMode="cover" />
                ) : (
                  <Text style={styles.logoPlaceholder}>No logo</Text>
                )}
              </View>
              <View style={styles.logoActions}>
                <TouchableOpacity
                  onPress={handlePickLogo}
                  style={styles.logoBtn}
                  activeOpacity={0.7}
                  accessibilityLabel={brandLogoDraft ? 'Replace brand logo' : 'Choose brand logo'}
                >
                  <Upload size={14} color={Theme.primary} />
                  <Text style={styles.logoBtnText}>{brandLogoDraft ? 'Replace' : 'Choose'}</Text>
                </TouchableOpacity>
                {brandLogoDraft ? (
                  <TouchableOpacity
                    onPress={() => setBrandLogoDraft(null)}
                    style={styles.logoBtn}
                    activeOpacity={0.7}
                    accessibilityLabel="Remove brand logo"
                  >
                    <Trash2 size={14} color={Theme.destructive} />
                    <Text style={[styles.logoBtnText, { color: Theme.destructive }]}>Remove</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>Accent color</Text>
            <View style={styles.swatchRow}>
              {BRAND_ACCENT_KEYS.map((key) => (
                <TouchableOpacity
                  key={key}
                  onPress={() => setBrandAccent(key)}
                  style={styles.swatchItem}
                  activeOpacity={0.7}
                  accessibilityLabel={`Accent color ${BRAND_ACCENT_LABELS[key]}`}
                  accessibilityState={{ selected: brandAccent === key }}
                >
                  <View
                    style={[
                      styles.swatch,
                      { backgroundColor: BRAND_ACCENTS[key].primary },
                      brandAccent === key && styles.swatchSelected,
                    ]}
                  >
                    {brandAccent === key ? <Check size={16} color="#fff" /> : null}
                  </View>
                  <Text
                    style={[
                      styles.swatchLabel,
                      brandAccent === key && styles.swatchLabelSelected,
                    ]}
                  >
                    {BRAND_ACCENT_LABELS[key]}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Button
              onPress={handleSaveBrand}
              loading={savingBrand}
              style={styles.actionButton}
            >
              Save brand
            </Button>
          </Card>
        ) : null}

        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Account</Text>
          <View style={styles.accountRow}>
            <Text style={styles.accountLabel}>Username</Text>
            <Text style={styles.accountValue}>{user?.username ?? '—'}</Text>
          </View>
          <View style={styles.accountRow}>
            <Text style={styles.accountLabel}>Role</Text>
            <Text style={styles.accountValue}>{user?.role ?? '—'}</Text>
          </View>
          <View style={styles.accountRow}>
            <Text style={styles.accountLabel}>Email</Text>
            <Text style={styles.accountValue} numberOfLines={1}>
              {user?.email ?? '—'}
            </Text>
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.muted },
  content: { padding: 16, paddingBottom: 40 },
  sectionCard: { marginBottom: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  sectionIcon: {
    width: 36,
    height: 36,
    borderRadius: Theme.radius,
    backgroundColor: Theme.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: Theme.foreground, marginBottom: 4 },
  sectionSubtitle: { fontSize: 13, color: Theme.mutedForeground, lineHeight: 18 },
  divider: { height: 1, backgroundColor: Theme.border, marginVertical: 14 },
  actionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  actionIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: Theme.muted,
    borderWidth: 1,
    borderColor: Theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTitle: { fontSize: 14, fontWeight: '600', color: Theme.foreground },
  actionDescription: { fontSize: 12, color: Theme.mutedForeground, lineHeight: 17, marginTop: 2 },
  actionButton: { marginBottom: 4 },
  helperText: { fontSize: 12, color: Theme.mutedForeground, lineHeight: 17, marginTop: 8 },
  connectionValue: { flexDirection: 'row', alignItems: 'center' },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginRight: 0 },
  notice: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Theme.border,
  },
  noticeText: { flex: 1, fontSize: 12, color: Theme.mutedForeground, lineHeight: 17 },
  accountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    paddingRight: 2,
    borderBottomWidth: 1,
    borderBottomColor: Theme.border,
  },
  accountLabel: { fontSize: 13, color: Theme.mutedForeground },
  accountValue: { fontSize: 13, fontWeight: '600', color: Theme.foreground, maxWidth: '60%', textAlign: 'right' },
  inputLabel: { fontSize: 13, fontWeight: '600', color: Theme.gray700, marginBottom: 6 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  logoPreview: {
    width: 64, height: 64, borderRadius: Theme.radius, backgroundColor: Theme.muted,
    borderWidth: 1, borderColor: Theme.border, alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImage: { width: '100%', height: '100%' },
  logoPlaceholder: { fontSize: 11, color: Theme.mutedForeground },
  logoActions: { flexDirection: 'row', gap: 8 },
  logoBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1,
    borderColor: Theme.border, borderRadius: Theme.radius, paddingHorizontal: 12,
    paddingVertical: 8, backgroundColor: Theme.background,
  },
  logoBtnText: { fontSize: 13, fontWeight: '600', color: Theme.foreground },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 14 },
  swatchItem: { alignItems: 'center', gap: 6, width: 46 },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: { borderWidth: 3, borderColor: Theme.foreground },
  swatchLabel: { fontSize: 11, color: Theme.mutedForeground },
  swatchLabelSelected: { color: Theme.foreground, fontWeight: '600' },
});
