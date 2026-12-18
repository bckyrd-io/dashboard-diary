import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Dimensions,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { BarChart } from 'react-native-chart-kit';
import { api } from '../services/api';
import { Card, ScreenHeader, StatusBadge } from '../components/ui';
import { Theme } from '../constants/Theme';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { checkLowStockAndNotify } from '../services/lowStockBackgroundTask';

interface ActivityListItem {
  activityId: number;
  activityType: string;
  description: string;
  amount: number;
  createdAt: string;
  resourcesUsed: string;
  assignedStaff: string;
  upcomingDates: string;
  involvedBranches: string;
}

const screenWidth = Dimensions.get('window').width;

export default function DashboardScreen() {
  const { user } = useAuth();
  const [activitiesList, setActivitiesList] = useState<ActivityListItem[]>([]);
  const [filtered, setFiltered] = useState<ActivityListItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchData = async () => {
    try {
      const userIdParam = user?.id ? `?userId=${user.id}` : '';
      const result = await api.get<{ activitiesList: ActivityListItem[] }>(`/api/dashboard${userIdParam}`);
      setActivitiesList(result.activitiesList ?? []);
      setFiltered(result.activitiesList ?? []);
      if (user?.id) {
        checkLowStockAndNotify(user.id).catch((stockErr) =>
          console.warn('Could not check low-stock alerts:', stockErr)
        );
      }
      setError('');
    } catch (err: any) {
      setError(err.message ?? 'Failed to load dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { fetchData(); }, [user?.id]);

  useEffect(() => {
    const q = search.toLowerCase();
    setFiltered(
      activitiesList.filter(
        (a) =>
          a.description.toLowerCase().includes(q) ||
          a.activityType.toLowerCase().includes(q) ||
          (a.assignedStaff ?? '').toLowerCase().includes(q)
      )
    );
  }, [search, activitiesList]);

  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);

  const onRefresh = () => { setRefreshing(true); fetchData(); };

  // Calculate revenue, expense, net profit from the SEARCHED subset,
  // so cards/graph always reflect exactly the rows being displayed.
  // With no search this equals the totals of everything the user can see.
  const searchedRevenue = filtered
    .filter((a) => a.activityType === 'Revenue')
    .reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const searchedExpense = filtered
    .filter((a) => a.activityType === 'Expense')
    .reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const searchedNetProfit = searchedRevenue - searchedExpense;

  // Build per-type summary from the searched subset for the stat cards
  const searchedByType = Array.from(
    new Set(filtered.map((a) => a.activityType).filter((t) => t !== 'Neutral'))
  ).map((t) => ({
    activityType: t,
    totalAmount: filtered
      .filter((a) => a.activityType === t)
      .reduce((sum, a) => sum + Number(a.amount || 0), 0),
  }));

  // Chart labels from the searched subset
  const chartLabels = searchedByType.map((a) => a.activityType);

  const hasChartData = chartLabels.length > 0;

  const escapeHtml = (value: unknown) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  // Export the currently filtered report as a PDF (HTML -> expo-print) and
  // open the native share sheet so it can be saved, printed or sent.
  const exportReport = async () => {
    try {
      const generatedAt = new Date().toLocaleString();
      const rows = filtered.length
        ? filtered
            .map(
              (a) => `
              <tr>
                <td>${escapeHtml(a.description)}</td>
                <td>${escapeHtml(a.activityType)}</td>
                <td>${escapeHtml(a.assignedStaff || '—')}</td>
                <td class="amount">MWK${Number(a.amount).toLocaleString()}</td>
                <td>${new Date(a.createdAt).toLocaleDateString()}</td>
              </tr>`
            )
            .join('')
        : `<tr><td colspan="5" class="empty">No activities found</td></tr>`;

      const html = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <style>
              body { font-family: Helvetica, Arial, sans-serif; color: #111; padding: 24px; }
              h1 { font-size: 20px; margin: 0 0 4px; }
              .meta { font-size: 11px; color: #666; margin-bottom: 16px; }
              .cards { display: flex; gap: 8px; margin-bottom: 16px; }
              .card { flex: 1; border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; }
              .card .label { font-size: 10px; color: #666; text-transform: uppercase; }
              .card .value { font-size: 15px; font-weight: bold; margin-top: 2px; }
              table { width: 100%; border-collapse: collapse; font-size: 11px; }
              th { background: #f3f4f6; text-align: left; padding: 6px 8px; border-bottom: 2px solid #ccc; }
              td { padding: 6px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
              .amount { text-align: right; font-weight: bold; white-space: nowrap; }
              th:nth-child(4) { text-align: right; }
              .empty { text-align: center; color: #999; padding: 24px; }
            </style>
          </head>
          <body>
            <h1>Activity Report</h1>
            <div class="meta">Generated ${generatedAt} · ${filtered.length} activit${
              filtered.length === 1 ? 'y' : 'ies'
            }${search ? ` · filter: "${escapeHtml(search)}"` : ''}</div>
            <div class="cards">
              <div class="card"><div class="label">Revenue</div><div class="value">MWK${searchedRevenue.toLocaleString()}</div></div>
              <div class="card"><div class="label">Expense</div><div class="value">MWK${searchedExpense.toLocaleString()}</div></div>
              <div class="card"><div class="label">Net Profit</div><div class="value">MWK${searchedNetProfit.toLocaleString()}</div></div>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Type</th>
                  <th>Staff</th>
                  <th>Amount</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </body>
        </html>`;

      const { uri: printedUri } = await Print.printToFileAsync({ html });
      // Expo Print may return a temporary/provider URI that the share sheet
      // cannot read on some Android builds. Copy it into our app-owned cache
      // and share that stable local file instead.
      const printedFile = new File(printedUri);
      if (!printedFile.exists || printedFile.size <= 0) {
        throw new Error('The PDF was generated but the file is empty or unavailable.');
      }
      const pdfFile = new File(Paths.cache, `activity-report-${Date.now()}.pdf`);
      await printedFile.copy(pdfFile);
      if (!pdfFile.exists || pdfFile.size <= 0) {
        throw new Error('Could not prepare the PDF for sharing.');
      }

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(pdfFile.uri, {
          mimeType: 'application/pdf',
          dialogTitle: 'Activity Report',
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('Report saved', `The PDF is ready at:\n${pdfFile.uri}`);
      }
    } catch (error) {
      console.error('Error exporting PDF:', error);
      Alert.alert('Error', 'Failed to export the report as PDF.');
    }
  };

  const typeColors: Record<string, string> = {
    Revenue: Theme.success,
    Expense: Theme.destructive,
    Neutral: Theme.mutedForeground,
  };

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Theme.primary} />
        <Text style={styles.loadingText}>Loading dashboard...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Theme.primary} />
        }
      >
        <ScreenHeader title="Analytics" />

        {error ? (
          <Card style={{ backgroundColor: '#fef2f2', borderColor: '#fecaca', marginBottom: 16 }}>
            <Text style={{ color: Theme.destructive, textAlign: 'center' }}>{error}</Text>
          </Card>
        ) : null}

        {/* Stat Cards — Revenue / Expense / Net Profit (reflect current search) */}
        <View style={styles.statsRow}>
          {searchedByType.map((activity) => (
            <Card key={activity.activityType} style={styles.statCard}>
              <Text style={styles.statLabel}>{activity.activityType}</Text>
              <Text style={[styles.statValue, { color: activity.activityType === 'Expense' ? Theme.destructive : Theme.primary }]}>
                MWK{activity.totalAmount.toLocaleString()}
              </Text>
            </Card>
          ))}
          <Card style={styles.statCard}>
            <Text style={styles.statLabel}>Net Profit</Text>
            <Text style={[styles.statValue, { color: searchedNetProfit >= 0 ? Theme.primary : Theme.destructive }]}>
              MWK{searchedNetProfit.toLocaleString()}
            </Text>
          </Card>
        </View>

        {/* Bar Chart */}
        {hasChartData && (
          <Card style={{ marginTop: 16, padding: 16 }}>
            <Text style={styles.chartTitle}>Metrics Overview</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {/* react-native-chart-kit BarChart on web expects a single dataset. Combine amounts into a single dataset matching chartLabels */}
              <BarChart
                data={{
                  labels: chartLabels,
                  datasets: [
                    {
                      data: chartLabels.map((label) => {
                        const match = searchedByType.find((a) => a.activityType === label);
                        return match ? match.totalAmount : 0;
                      }),
                    },
                  ],
                }}
                width={Math.max(screenWidth - 64, chartLabels.length * 100)}
                height={220}
                yAxisLabel="MWK"
                yAxisSuffix=""
                chartConfig={{
                  backgroundColor: Theme.background,
                  backgroundGradientFrom: Theme.background,
                  backgroundGradientTo: Theme.background,
                  decimalPlaces: 0,
                  color: (opacity = 1) => `rgba(0, 0, 0, ${opacity})`,
                  labelColor: () => Theme.mutedForeground,
                  barPercentage: 0.6,
                  propsForBackgroundLines: {
                    strokeDasharray: '4',
                    stroke: Theme.gray200,
                  },
                }}
                style={{ borderRadius: Theme.radius }}
                fromZero
              />
            </ScrollView>
            {/* Custom Legend */}
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: Theme.primary }]} />
                <Text style={styles.legendText}>Revenue</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#ff4d4d' }]} />
                <Text style={styles.legendText}>Expense</Text>
              </View>
            </View>
          </Card>
        )}

        {!hasChartData && !error && (
          <Card style={{ marginTop: 16, padding: 32, alignItems: 'center' }}>
            <Text style={{ color: Theme.mutedForeground }}>No activity data to display</Text>
          </Card>
        )}

        {/* Activities Report Section */}
        <View style={styles.reportSection}>
          <View style={styles.reportHeader}>
            <Text style={styles.reportTitle}>Activities ({filtered.length})</Text>
            <TouchableOpacity onPress={exportReport} style={styles.exportBtn}>
              <Text style={styles.exportText}>Export PDF</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search activities..."
            placeholderTextColor={Theme.mutedForeground}
            style={styles.searchInput}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={true} contentContainerStyle={{ minWidth: '100%' }}>
            <View style={styles.table}>
              <View style={styles.tableHeaderRow}>
                <Text style={[styles.th, styles.colDescription]}>Description</Text>
                <Text style={[styles.th, styles.colType]}>Type</Text>
                <Text style={[styles.th, styles.colStaff]}>Staff</Text>
                <Text style={[styles.th, styles.colAmount]}>Amount</Text>
                <Text style={[styles.th, styles.colDate]}>Date</Text>
              </View>
              {filtered.map((item, index) => (
                <View
                  key={item.activityId}
                  style={[styles.tableRow, index % 2 === 1 && styles.tableRowAlt]}
                >
                  <View style={styles.colDescription}>
                    <Text style={styles.tdDescription} numberOfLines={2}>
                      {item.description}
                    </Text>
                    {item.resourcesUsed || item.involvedBranches ? (
                      <Text style={styles.tdSecondary} numberOfLines={1}>
                        {[item.resourcesUsed, item.involvedBranches].filter(Boolean).join(' • ')}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.colType}>
                    <StatusBadge status={item.activityType} />
                  </View>
                  <Text style={[styles.td, styles.colStaff]} numberOfLines={1}>
                    {item.assignedStaff || '—'}
                  </Text>
                  <Text
                    style={[
                      styles.td,
                      styles.colAmount,
                      { color: typeColors[item.activityType] ?? Theme.gray600, fontWeight: '700' },
                    ]}
                  >
                    MWK{Number(item.amount).toLocaleString()}
                  </Text>
                  <Text style={[styles.td, styles.colDate]}>
                    {new Date(item.createdAt).toLocaleDateString()}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
          {filtered.length === 0 && !loading && (
            <Card style={{ padding: 24, alignItems: 'center' }}>
              <Text style={{ color: Theme.mutedForeground }}>No activities found</Text>
            </Card>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.muted },
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Theme.muted },
  loadingText: { color: Theme.mutedForeground, marginTop: 12 },
  scrollContent: { paddingHorizontal: 16, paddingVertical: 16, paddingBottom: 40 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statCard: { minWidth: '47%', flexGrow: 1, padding: 16 },
  statLabel: { fontSize: 14, fontWeight: '600', color: Theme.gray700, marginBottom: 4 },
  statValue: { fontSize: 20, fontWeight: 'bold' },
  chartTitle: { fontSize: 16, fontWeight: 'bold', color: Theme.gray700, marginBottom: 12 },
  legendRow: { flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 3 },
  legendText: { fontSize: 13, color: Theme.mutedForeground },
  reportSection: { marginTop: 16 },
  reportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  reportTitle: { fontSize: 16, fontWeight: 'bold', color: Theme.gray700 },
  exportBtn: {
    backgroundColor: Theme.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Theme.radius,
  },
  exportText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  searchInput: {
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: Theme.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Theme.background,
    color: Theme.foreground,
    fontSize: 14,
    marginBottom: 12,
  },
  table: {
    backgroundColor: Theme.background,
    borderRadius: Theme.radius,
    borderWidth: 1,
    borderColor: Theme.border,
    overflow: 'hidden',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: Theme.muted,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: Theme.border,
    alignItems: 'center',
    gap: 8,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: Theme.border,
    alignItems: 'center',
    gap: 8,
  },
  tableRowAlt: { backgroundColor: Theme.muted },
  th: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.mutedForeground,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  td: { fontSize: 13, color: Theme.foreground },
  tdDescription: { fontSize: 13, fontWeight: '600', color: Theme.foreground },
  tdSecondary: { fontSize: 11, color: Theme.mutedForeground, marginTop: 2 },
  colDescription: { minWidth: 170, flex: 2 },
  colType: { minWidth: 96, flex: 1 },
  colStaff: { minWidth: 90, flex: 1 },
  colAmount: { minWidth: 110, flex: 1, textAlign: 'right' },
  colDate: { minWidth: 92, flex: 1, textAlign: 'right' },
});
