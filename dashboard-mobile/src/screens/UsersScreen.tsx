import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Text,
  TouchableOpacity,
  View,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Mail, Pencil, UserPlus, Users as UsersIcon } from 'lucide-react-native';
import { api } from '../services/api';
import { Badge, Button, Card, EmptyState, ErrorState, ScreenHeader } from '../components/ui';
import { Theme } from '../constants/Theme';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';

interface User {
  id: number;
  username: string;
  email: string;
  role: string;
  branchId: number;
  createdAt: string;
}

export default function UsersScreen() {
  const navigation = useNavigation();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchUsers = useCallback(async () => {
    try {
      // Server scopes the list by role: non-admins only ever receive their own row
      const qs = user?.id ? `?userId=${user.id}` : '';
      const result = await api.get<{ users: User[] }>(`/api/users${qs}`);
      setUsers(result.users ?? []);
      setError('');
    } catch (err: any) {
      setError(err.message ?? 'Failed to load users.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useFocusEffect(useCallback(() => { fetchUsers(); }, [fetchUsers]));

  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);

  if (loading)
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={Theme.primary} />
      </View>
    );

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader
        title="User Management"
        action={
          isAdmin ? (
            <Button
              style={{ paddingHorizontal: 12 }}
              onPress={() => navigation.navigate('AddUser' as never)}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <UserPlus size={16} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '600', marginLeft: 4 }}>Add</Text>
              </View>
            </Button>
          ) : undefined
        }
      />
      {error ? <ErrorState message={error} /> : null}
      <FlatList
        data={users}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); fetchUsers(); }}
            tintColor={Theme.primary}
          />
        }
        ListEmptyComponent={<EmptyState icon={UsersIcon} message="No users found" />}
        renderItem={({ item }) => (
          <Card style={{ marginBottom: 12 }}>
            <View style={styles.userRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{item.username.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.userName}>{item.username}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                  <Mail size={13} color={Theme.mutedForeground} />
                  <Text style={styles.userEmail}>{item.email}</Text>
                </View>
              </View>
              <Badge label={item.role} variant="outline" />
              {/* Admins can edit anyone; cashiers only their own row */}
              {isAdmin || item.id === user?.id ? (
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => (navigation as any).navigate('EditUser', { user: item })}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Pencil size={16} color={Theme.primary} />
                </TouchableOpacity>
              ) : null}
            </View>
          </Card>
        )}
      />
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.muted },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Theme.muted },
  userRow: { flexDirection: 'row', alignItems: 'center' },
  editBtn: {
    marginLeft: 8,
    padding: 8,
    borderRadius: Theme.radius,
    backgroundColor: Theme.primaryLight,
  },
  avatar: {
    width: 40, height: 40, borderRadius: Theme.radius, backgroundColor: Theme.gray100,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: Theme.gray700, fontWeight: 'bold', fontSize: 16 },
  userName: { fontWeight: '600', color: Theme.gray900 },
  userEmail: { color: Theme.mutedForeground, fontSize: 12, marginLeft: 4 },
});
