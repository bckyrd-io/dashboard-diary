import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../services/api';
import { registerLowStockBackgroundTask, unregisterLowStockBackgroundTask } from '../services/lowStockBackgroundTask';

interface User {
  id: number;
  username: string;
  email: string;
  role: string;
  branchId: number;
  image: string | null;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (updated: Partial<User>) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // A cached user without the server-issued token is not an authenticated session.
    Promise.all([AsyncStorage.getItem('user'), AsyncStorage.getItem('authToken')])
      .then(([stored, token]) => {
        if (stored && token) setUser(JSON.parse(stored));
        else return Promise.all([AsyncStorage.removeItem('user'), AsyncStorage.removeItem('authToken')]);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (loading) return;
    if (user) {
      registerLowStockBackgroundTask().catch(() => undefined);
    } else {
      unregisterLowStockBackgroundTask().catch(() => undefined);
    }
  }, [loading, user?.id]);

  const login = async (username: string, password: string) => {
    const result = await api.post<{ success: boolean; user: User; token: string; message?: string }>(
      '/api/users/login',
      { username, password }
    );
    if (!result.success) throw new Error(result.message ?? 'Login failed');
    await AsyncStorage.setItem('authToken', result.token);
    await AsyncStorage.setItem('user', JSON.stringify(result.user));
    setUser(result.user);
  };

  const logout = async () => {
    await AsyncStorage.multiRemove(['user', 'authToken']);
    setUser(null);
  };

  const updateUser = async (updated: Partial<User>) => {
    setUser((current) => {
      if (!current) return current;
      const next = { ...current, ...updated };
      AsyncStorage.setItem('user', JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
