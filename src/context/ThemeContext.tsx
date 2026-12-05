// ─── Theme Context ──────────────────────────────────────────────────
// Provides theme selection and options to the entire app.

import React, { createContext, useContext, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import type { ThemeOptions, ThemePreset } from '../types';
import { resolveOptions } from '../themes';
import {
  saveSystemMemory,
  getDesktopSystemMemorySync,
  SYSTEM_MEMORY_HYDRATED_EVENT,
  type SystemThemeSettings,
} from '../services/systemStorage';

interface ThemeContextValue {
  // Current theme
  currentThemeId: string;
  setThemeId: (id: string) => void;

  // Options
  options: ThemeOptions;
  setOptions: (options: Partial<ThemeOptions>) => void;
  setThemeOptions: (targetThemeId: string, options: Partial<ThemeOptions>) => void;
  resetOptions: (themeId?: string) => void;
  getOptionsForTheme: (themeId: string) => ThemeOptions;
  getUserOptionsForTheme: (themeId: string) => Partial<ThemeOptions>;

  // Presets
  presets: ThemePreset[];
  savePreset: (name: string) => void;
  loadPreset: (presetId: string) => void;
  deletePreset: (presetId: string) => void;
  exportPresets: () => string;
  importPresets: (json: string) => boolean;

  // Per-client default
  clientDefaults: Record<string, string>; // clientId → themeId
  setClientDefault: (clientId: string, themeId: string | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = 'invoice-theme-settings';
const THEME_OPTIONS_MAP_KEY = 'invoice-theme-options-map';
const PRESETS_KEY = 'invoice-theme-presets';
const CLIENT_DEFAULTS_KEY = 'invoice-client-theme-defaults';

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
}

function saveToStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error(`Failed to save to ${key}:`, e);
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [syncThemeSettings] = useState<SystemThemeSettings | null>(
    () => getDesktopSystemMemorySync()?.themeSettings || null
  );

  const [currentThemeId, setCurrentThemeId] = useState<string>(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return loadFromStorage<{ themeId: string }>(STORAGE_KEY, { themeId: 'classic' }).themeId;
    }
    if (syncThemeSettings?.currentThemeId) {
      saveToStorage(STORAGE_KEY, { themeId: syncThemeSettings.currentThemeId });
      return syncThemeSettings.currentThemeId;
    }
    return 'classic';
  });

  const [userOptionsByTheme, setUserOptionsByTheme] = useState<Record<string, Partial<ThemeOptions>>>(() => {
    try {
      const stored = localStorage.getItem(THEME_OPTIONS_MAP_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      }
      // Migrate legacy single-theme options if present
      const legacy = localStorage.getItem(STORAGE_KEY + '-options');
      if (legacy) {
        const parsed = JSON.parse(legacy);
        const cur = loadFromStorage<{ themeId: string }>(STORAGE_KEY, { themeId: 'classic' }).themeId;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return { [cur]: parsed };
        }
      }
      if (syncThemeSettings?.optionsByTheme && typeof syncThemeSettings.optionsByTheme === 'object') {
        saveToStorage(THEME_OPTIONS_MAP_KEY, syncThemeSettings.optionsByTheme);
        return syncThemeSettings.optionsByTheme;
      }
      return {};
    } catch {
      return {};
    }
  });

  const [presets, setPresets] = useState<ThemePreset[]>(() => {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (raw) {
      const loaded = loadFromStorage<ThemePreset[]>(PRESETS_KEY, []);
      return Array.isArray(loaded) ? loaded : [];
    }
    if (Array.isArray(syncThemeSettings?.presets)) {
      saveToStorage(PRESETS_KEY, syncThemeSettings.presets);
      return syncThemeSettings.presets;
    }
    return [];
  });

  const [clientDefaults, setClientDefaults] = useState<Record<string, string>>(() => {
    const raw = localStorage.getItem(CLIENT_DEFAULTS_KEY);
    if (raw) {
      const loaded = loadFromStorage<Record<string, string>>(CLIENT_DEFAULTS_KEY, {});
      return loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
    }
    if (syncThemeSettings?.clientDefaults && typeof syncThemeSettings.clientDefaults === 'object') {
      saveToStorage(CLIENT_DEFAULTS_KEY, syncThemeSettings.clientDefaults);
      return syncThemeSettings.clientDefaults;
    }
    return {};
  });

  const getOptionsForTheme = useCallback((themeId: string): ThemeOptions => {
    const themeOverrides = userOptionsByTheme[themeId] || {};
    return resolveOptions(themeId, themeOverrides);
  }, [userOptionsByTheme]);

  const getUserOptionsForTheme = useCallback((themeId: string): Partial<ThemeOptions> => {
    return userOptionsByTheme[themeId] || {};
  }, [userOptionsByTheme]);

  const options = useMemo(
    () => getOptionsForTheme(currentThemeId),
    [getOptionsForTheme, currentThemeId]
  );

  const syncToSystemMemory = useCallback(
    (
      themeId: string,
      optionsMap: Record<string, Partial<ThemeOptions>>,
      currentPresets: ThemePreset[],
      currentClientDefaults: Record<string, string>
    ) => {
      try {
        const rawInvoices = localStorage.getItem('offline-software-invoices-v2');
        const rawBusiness = localStorage.getItem('offline-software-business-profile-v2');
        const rawClients = localStorage.getItem('offline-software-clients-v2');
        const rawSetup = localStorage.getItem('offline-software-setup-completed-v1');

        if (rawBusiness || rawInvoices) {
          saveSystemMemory({
            invoices: rawInvoices ? JSON.parse(rawInvoices) : [],
            businessProfile: rawBusiness ? JSON.parse(rawBusiness) : ({ name: '' } as any),
            clients: rawClients ? JSON.parse(rawClients) : [],
            hasCompletedSetup: Boolean(rawSetup),
            themeSettings: {
              currentThemeId: themeId,
              optionsByTheme: optionsMap,
              presets: currentPresets,
              clientDefaults: currentClientDefaults,
            },
          });
        }
      } catch {
        // ignore
      }
    },
    []
  );

  // Sync theme state if system memory is asynchronously hydrated after initial boot
  useEffect(() => {
    const handleMemoryHydrated = (event: Event) => {
      const themeSettings = (event as CustomEvent<{ themeSettings?: SystemThemeSettings }>).detail?.themeSettings;
      if (!themeSettings) return;
      if (themeSettings.currentThemeId) {
        setCurrentThemeId(themeSettings.currentThemeId);
        saveToStorage(STORAGE_KEY, { themeId: themeSettings.currentThemeId });
      }
      if (themeSettings.optionsByTheme && typeof themeSettings.optionsByTheme === 'object') {
        setUserOptionsByTheme(themeSettings.optionsByTheme);
        saveToStorage(THEME_OPTIONS_MAP_KEY, themeSettings.optionsByTheme);
      }
      if (Array.isArray(themeSettings.presets)) {
        setPresets(themeSettings.presets);
        saveToStorage(PRESETS_KEY, themeSettings.presets);
      }
      if (themeSettings.clientDefaults && typeof themeSettings.clientDefaults === 'object') {
        setClientDefaults(themeSettings.clientDefaults);
        saveToStorage(CLIENT_DEFAULTS_KEY, themeSettings.clientDefaults);
      }
    };

    window.addEventListener(SYSTEM_MEMORY_HYDRATED_EVENT, handleMemoryHydrated);
    return () => window.removeEventListener(SYSTEM_MEMORY_HYDRATED_EVENT, handleMemoryHydrated);
  }, []);

  // Persist theme settings cleanly outside state updaters (safe under StrictMode and rapid toggles)
  const hasHydratedRef = useRef(false);
  useEffect(() => {
    if (!hasHydratedRef.current) {
      hasHydratedRef.current = true;
      return;
    }
    saveToStorage(STORAGE_KEY, { themeId: currentThemeId });
    saveToStorage(THEME_OPTIONS_MAP_KEY, userOptionsByTheme);
    saveToStorage(PRESETS_KEY, presets);
    saveToStorage(CLIENT_DEFAULTS_KEY, clientDefaults);

    const timer = window.setTimeout(() => {
      syncToSystemMemory(currentThemeId, userOptionsByTheme, presets, clientDefaults);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [currentThemeId, userOptionsByTheme, presets, clientDefaults, syncToSystemMemory]);

  const setThemeId = useCallback((id: string) => {
    setCurrentThemeId(id);
  }, []);

  const setOptions = useCallback((partial: Partial<ThemeOptions>) => {
    setUserOptionsByTheme((prev) => {
      const currentOverrides = prev[currentThemeId] || {};
      return {
        ...prev,
        [currentThemeId]: { ...currentOverrides, ...partial },
      };
    });
  }, [currentThemeId]);

  const setThemeOptions = useCallback((targetThemeId: string, partial: Partial<ThemeOptions>) => {
    setUserOptionsByTheme((prev) => {
      const currentOverrides = prev[targetThemeId] || {};
      return {
        ...prev,
        [targetThemeId]: { ...currentOverrides, ...partial },
      };
    });
  }, []);

  const resetOptions = useCallback((targetThemeId?: string) => {
    const idToReset = targetThemeId || currentThemeId;
    setUserOptionsByTheme((prev) => {
      const next = { ...prev };
      delete next[idToReset];
      return next;
    });
  }, [currentThemeId]);

  const savePreset = useCallback((name: string) => {
    setPresets((prev) => {
      const preset: ThemePreset = {
        id: `preset-${Date.now()}`,
        name,
        themeId: currentThemeId,
        options,
        createdAt: new Date().toISOString(),
      };
      return [...prev, preset];
    });
  }, [currentThemeId, options]);

  const loadPreset = useCallback((presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    setCurrentThemeId(preset.themeId);
    setUserOptionsByTheme((prev) => ({
      ...prev,
      [preset.themeId]: preset.options,
    }));
  }, [presets]);

  const deletePreset = useCallback((presetId: string) => {
    setPresets((prev) => prev.filter((p) => p.id !== presetId));
  }, []);

  const exportPresets = useCallback(() => {
    return JSON.stringify(presets, null, 2);
  }, [presets]);

  const importPresets = useCallback((json: string): boolean => {
    try {
      const imported = JSON.parse(json) as ThemePreset[];
      if (!Array.isArray(imported)) return false;
      setPresets((prev) => [...prev, ...imported]);
      return true;
    } catch (e) {
      console.error('Failed to import presets:', e);
      return false;
    }
  }, []);

  const setClientDefault = useCallback((clientId: string, themeId: string | null) => {
    setClientDefaults((prev) => {
      const next = { ...prev };
      if (themeId) {
        next[clientId] = themeId;
      } else {
        delete next[clientId];
      }
      saveToStorage(CLIENT_DEFAULTS_KEY, next);
      return next;
    });
  }, []);

  const value: ThemeContextValue = useMemo(() => ({
    currentThemeId,
    setThemeId,
    options,
    setOptions,
    setThemeOptions,
    resetOptions,
    getOptionsForTheme,
    getUserOptionsForTheme,
    presets,
    savePreset,
    loadPreset,
    deletePreset,
    exportPresets,
    importPresets,
    clientDefaults,
    setClientDefault,
  }), [
    currentThemeId,
    setThemeId,
    options,
    setOptions,
    setThemeOptions,
    resetOptions,
    getOptionsForTheme,
    getUserOptionsForTheme,
    presets,
    savePreset,
    loadPreset,
    deletePreset,
    exportPresets,
    importPresets,
    clientDefaults,
    setClientDefault,
  ]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
