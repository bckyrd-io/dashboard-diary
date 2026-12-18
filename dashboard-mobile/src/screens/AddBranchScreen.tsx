import React, { useMemo, useState } from 'react';
import { Alert, Text, TouchableOpacity, View, StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { api } from '../services/api';
import { Button, Input, ScreenHeader } from '../components/ui';
import { Theme } from '../constants/Theme';
import { useBrand } from '../context/BrandContext';

export default function AddBranchScreen() {
  const navigation = useNavigation();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktopOrTablet = windowWidth >= 768;
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [tagId, setTagId] = useState('');
  const [loading, setLoading] = useState(false);
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);

  const submit = async () => {
    if (!name.trim() || !location.trim())
      return Alert.alert('Validation', 'Name and location are required.');
    setLoading(true);
    try {
      const result = await api.post<{ success: boolean; message?: string }>('/api/branches', {
        name,
        location,
        // Optional NFC tag ID of the workstation tag at this branch; empty
        // means "no tag yet" and is stored as null on the server.
        tagId: tagId.trim(),
      });
      if (!result.success) throw new Error(result.message ?? 'Could not create branch.');
      Alert.alert('Success', 'Branch created successfully.');
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Error', err.message ?? 'Could not create branch.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader
        title="New Branch"
        back={() => navigation.goBack()}
      />
      <View style={[styles.form, { width: isDesktopOrTablet ? '70%' : undefined, alignSelf: isDesktopOrTablet ? 'center' : 'stretch' }]}>
        <Text style={styles.label}>Branch name</Text>
        <Input value={name} onChangeText={setName} placeholder="e.g. North Farm" style={{ marginBottom: 16 }} />
        <Text style={styles.label}>Location</Text>
        <Input value={location} onChangeText={setLocation} placeholder="e.g. Lilongwe" style={{ marginBottom: 16 }} />
        <Text style={styles.label}>NFC tag ID (optional)</Text>
        <Input
          value={tagId}
          onChangeText={setTagId}
          placeholder="e.g. STATION-001"
          autoCapitalize="characters"
          autoCorrect={false}
          style={{ marginBottom: 6 }}
        />
        <Text style={styles.help}>
          The workstation tag staff tap for NFC check-in. Must be unique per
          branch; leave blank to assign a tag later.
        </Text>
        <View style={{ height: 16 }} />
        <Button loading={loading} onPress={submit}>
          {loading ? 'Creating...' : 'Create branch'}
        </Button>
      </View>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.muted },
  form: {
    marginHorizontal: 16,
    backgroundColor: Theme.background,
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: Theme.radius,
    padding: 16,
  },
  label: { fontSize: 13, fontWeight: '600', color: Theme.gray700, marginBottom: 6 },
  help: { fontSize: 12, color: Theme.mutedForeground, lineHeight: 17 },
});
