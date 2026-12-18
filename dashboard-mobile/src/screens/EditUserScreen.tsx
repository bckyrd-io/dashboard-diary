import React, { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Check } from 'lucide-react-native';
import { api } from '../services/api';
import { Button, Card, Input, ScreenHeader } from '../components/ui';
import { Theme } from '../constants/Theme';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';

interface Branch {
  id: number;
  name: string;
  location: string;
}

interface EditableUser {
  id: number;
  username: string;
  email: string;
  role: string;
  branchId?: number | null;
}

// Only two roles exist: admin and Cashier (both are staff members).
const ROLES = [
  { value: 'Cashier', label: 'Cashier' },
  { value: 'admin', label: 'Admin' },
];

/**
 * Edit user credentials.
 *
 *  - admin   -> can edit any user, including role and branch
 *  - cashier -> can edit only their own username / email / password
 */
export default function EditUserScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { user: currentUser, updateUser } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktopOrTablet = windowWidth >= 768;

  const target = (route.params as { user?: EditableUser })?.user;
  const isAdmin = currentUser?.role === 'admin';
  // Non-admins may only ever edit their own row (server enforces this too).
  const canEditTarget = Boolean(target && (isAdmin || currentUser?.id === target.id));

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<number>(target?.branchId ?? 0);
  const [role, setRole] = useState(target?.role ?? 'Cashier');
  const [username, setUsername] = useState(target?.username ?? '');
  const [email, setEmail] = useState(target?.email ?? '');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Branch chips are only relevant when the requester may change the branch.
    if (!isAdmin) return;
    api.get<{ branches: Branch[] }>('/api/branches')
      .then((result) => setBranches(result.branches ?? []))
      .catch(() => {});
  }, [isAdmin]);

  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);

  const submit = async () => {
    if (!target) return;
    if (!canEditTarget) {
      return Alert.alert('Not allowed', 'You can only edit your own account.');
    }
    if (!username.trim() || !email.trim()) {
      return Alert.alert('Validation', 'Full name and email are required.');
    }
    // Password is optional when editing — blank keeps the current one.
    if (password && password.length < 4) {
      return Alert.alert('Validation', 'Password must be at least 4 characters.');
    }

    setLoading(true);
    try {
      const payload: Record<string, unknown> = {
        username: username.trim(),
        email: email.trim(),
      };
      if (password) payload.password = password;

      if (isAdmin) {
        payload.role = role;
        if (branchId) payload.branchId = branchId;
      }

      const result = await api.put<{ success?: boolean; message?: string }>(
        `/api/users/${target.id}`,
        payload
      );
      if (result.success === false) throw new Error(result.message ?? 'Failed to update user');

      if (currentUser?.id === target.id) {
        await updateUser({ username: username.trim(), email: email.trim(), ...(isAdmin ? { role, branchId } : {}) });
      }

      Alert.alert('Success', 'User updated successfully.');
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Error', err.message ?? 'Could not update user.');
    } finally {
      setLoading(false);
    }
  };

  if (!target) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader title="Edit User" back={() => navigation.goBack()} />
        <View style={styles.content}>
          <Card>
            <Text style={styles.errorText}>No user selected.</Text>
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader
        title={isAdmin && currentUser?.id !== target.id ? 'Edit User' : 'Edit My Account'}
        back={() => navigation.goBack()}
      />
      <View style={[styles.content, { width: isDesktopOrTablet ? '70%' : undefined, alignSelf: isDesktopOrTablet ? 'center' : 'stretch' }]}>
        <Card>
          <View style={styles.form}>
            {/* Role — admin only */}
            {isAdmin ? (
              <View>
                <Text style={styles.label}>Role</Text>
                <View style={styles.chipContainer}>
                  {ROLES.map((r) => (
                    <TouchableOpacity
                      key={r.value}
                      onPress={() => setRole(r.value)}
                      style={[
                        styles.chip,
                        role === r.value ? styles.chipSelected : styles.chipUnselected,
                      ]}
                    >
                      <View style={styles.chipRow}>
                        {role === r.value ? <Check size={14} color={Theme.primary} /> : null}
                        <Text style={[
                          styles.chipText,
                          role === r.value ? styles.chipTextSelected : styles.chipTextUnselected,
                        ]}>
                          {r.label}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.roleHint}>
                  Admins see all business data; cashiers only see their own activity.
                </Text>
              </View>
            ) : null}

            {/* Branch — admin only */}
            {isAdmin && branches.length > 0 ? (
              <View>
                <Text style={styles.label}>Branch</Text>
                <View style={styles.chipContainer}>
                  {branches.map((branch) => (
                    <TouchableOpacity
                      key={branch.id}
                      onPress={() => setBranchId(branch.id)}
                      style={[
                        styles.chip,
                        branchId === branch.id ? styles.chipSelected : styles.chipUnselected,
                      ]}
                    >
                      <View style={styles.chipRow}>
                        {branchId === branch.id ? <Check size={14} color={Theme.primary} /> : null}
                        <Text style={[
                          styles.chipText,
                          branchId === branch.id ? styles.chipTextSelected : styles.chipTextUnselected,
                        ]}>
                          {branch.name}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}

            <View>
              <Text style={styles.label}>Full name</Text>
              <Input value={username} onChangeText={setUsername} placeholder="Full name" />
            </View>

            <View>
              <Text style={styles.label}>Email</Text>
              <Input
                value={email}
                onChangeText={setEmail}
                placeholder="name@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>

            <View>
              <Text style={styles.label}>New password</Text>
              <Input
                value={password}
                onChangeText={setPassword}
                placeholder="Leave blank to keep current password"
                secureTextEntry
              />
              <Text style={styles.hint}>Minimum 4 characters · blank keeps the existing password</Text>
            </View>

            <Button loading={loading} onPress={submit}>
              {loading ? 'Saving...' : 'Save changes'}
            </Button>
          </View>
        </Card>
      </View>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.gray50,
  },
  content: {
    marginHorizontal: 16,
  },
  form: {
    gap: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: Theme.gray700,
    marginBottom: 4,
  },
  roleHint: {
    fontSize: 11,
    color: Theme.gray500,
    marginTop: 6,
  },
  hint: {
    fontSize: 11,
    color: Theme.gray500,
    marginTop: 6,
  },
  errorText: {
    fontSize: 14,
    color: Theme.gray700,
    textAlign: 'center',
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  chipSelected: {
    backgroundColor: Theme.primaryLight,
    borderColor: Theme.primary,
  },
  chipUnselected: {
    backgroundColor: Theme.background,
    borderColor: Theme.gray300,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chipText: {
    fontSize: 14,
    marginLeft: 4,
  },
  chipTextSelected: {
    color: Theme.primary,
    fontWeight: '600',
  },
  chipTextUnselected: {
    color: Theme.gray700,
  },
});
