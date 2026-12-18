import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { applyBrandAccent } from '../constants/Theme';
import {
  BRAND_ACCENTS,
  DEFAULT_BRAND_NAME,
  type BrandAccent,
} from '../constants/brandColors';
import { rawRequest } from '../services/http';

const BRAND_STORAGE_KEY = '@brand_profile';

export type BrandProfile = {
  name: string;
  accent: BrandAccent;
};

const DEFAULT_PROFILE: BrandProfile = {
  name: DEFAULT_BRAND_NAME,
  accent: 'green',
};

type BrandContextType = {
  brandName: string;
  accent: BrandAccent;
  /** Bumped on every accent change — screens key their stylesheets on it. */
  version: number;
  /** Applies the profile locally (+ persists it) and, when sync is set, saves it to the server. */
  saveBrand: (next: BrandProfile, options?: { sync?: boolean }) => Promise<boolean>;
  /** Re-reads the brand from the server (after login / session restore). */
  refreshFromServer: () => Promise<void>;
  /** Back to the generic defaults (on logout), dropping the cached profile. */
  resetBrand: () => Promise<void>;
};

const BrandContext = createContext<BrandContextType | null>(null);

function isAccent(value: unknown): value is BrandAccent {
  return typeof value === 'string' && value in BRAND_ACCENTS;
}

export function BrandProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<BrandProfile>(DEFAULT_PROFILE);
  const [version, setVersion] = useState(0);

  const applyProfile = useCallback((next: BrandProfile) => {
    applyBrandAccent(BRAND_ACCENTS[next.accent]);
    setProfile(next);
    setVersion((current) => current + 1);
  }, []);

  // Restore the cached brand before the first screen paints so the splash →
  // landing transition already uses the client's name and color.
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(BRAND_STORAGE_KEY)
      .then((stored) => {
        if (cancelled || !stored) return;
        try {
          const parsed = JSON.parse(stored) as Partial<BrandProfile>;
          if (typeof parsed.name === 'string' && parsed.name.trim() && isAccent(parsed.accent)) {
            applyProfile({ name: parsed.name.trim(), accent: parsed.accent });
          }
        } catch {
          // Corrupt cache — fall back to defaults rather than crash at boot.
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [applyProfile]);

  const persist = useCallback(async (next: BrandProfile) => {
    await AsyncStorage.setItem(BRAND_STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  const saveBrand = useCallback(
    async (next: BrandProfile, options?: { sync?: boolean }): Promise<boolean> => {
      const clean: BrandProfile = {
        name: next.name.trim() || DEFAULT_BRAND_NAME,
        accent: isAccent(next.accent) ? next.accent : DEFAULT_PROFILE.accent,
      };
      applyProfile(clean);
      await persist(clean);

      if (!options?.sync) return false;
      try {
        await rawRequest('/api/brand', {
          method: 'PATCH',
          body: JSON.stringify({ name: clean.name, accent: clean.accent }),
        });
        return true;
      } catch {
        // Offline or not an admin — the local profile still applies.
        return false;
      }
    },
    [applyProfile, persist]
  );

  const refreshFromServer = useCallback(async () => {
    try {
      const result = await rawRequest<{
        success: boolean;
        brand?: { name: string; accent: string };
      }>('/api/brand');
      const brand = result?.brand;
      if (!brand || typeof brand.name !== 'string' || !isAccent(brand.accent)) return;
      const next: BrandProfile = { name: brand.name.trim(), accent: brand.accent };
      applyProfile(next);
      await persist(next);
    } catch {
      // Not signed in, offline, or an older server — keep whatever is cached.
    }
  }, [applyProfile, persist]);

  const resetBrand = useCallback(async () => {
    await AsyncStorage.removeItem(BRAND_STORAGE_KEY).catch(() => undefined);
    applyProfile(DEFAULT_PROFILE);
  }, [applyProfile]);

  const value = useMemo<BrandContextType>(
    () => ({
      brandName: profile.name,
      accent: profile.accent,
      version,
      saveBrand,
      refreshFromServer,
      resetBrand,
    }),
    [profile.name, profile.accent, version, saveBrand, refreshFromServer, resetBrand]
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  const ctx = useContext(BrandContext);
  if (!ctx) throw new Error('useBrand must be used inside BrandProvider');
  return ctx;
}
