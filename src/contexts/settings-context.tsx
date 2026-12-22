"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";

export type ThemeMode = "light" | "dark" | "system";

export type SystemSettings = {
  theme: ThemeMode;
  language: string;
  dateFormat: string;
  timeFormat: string;
};

export type SettingsContextValue = {
  systemInfo: SystemSettings;
  toggleTheme: (theme: ThemeMode) => void;
  setLanguage: (lang: string) => void;
  setDateFormat: (format: string) => void;
  setTimeFormat: (format: string) => void;
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

const DEFAULT_SETTINGS: SystemSettings = {
  theme: "system",
  language: "ar",
  dateFormat: "DD/MM/YYYY",
  timeFormat: "24h",
};

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [systemInfo, setSystemInfo] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [mounted, setMounted] = useState(false);

  // Load from localStorage on mount
  useEffect(() => {
    setMounted(true);
    try {
      const saved = localStorage.getItem("rider-garage-settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        setSystemInfo((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // Ignore parse errors
    }
  }, []);

  // Save to localStorage whenever settings change
  useEffect(() => {
    if (!mounted) return;
    try {
      localStorage.setItem("rider-garage-settings", JSON.stringify(systemInfo));
    } catch {
      // Ignore quota errors
    }
  }, [systemInfo, mounted]);

  const toggleTheme = useCallback((theme: ThemeMode) => {
    setSystemInfo((prev) => ({ ...prev, theme }));
  }, []);

  const setLanguage = useCallback((lang: string) => {
    setSystemInfo((prev) => ({ ...prev, language: lang }));
  }, []);

  const setDateFormat = useCallback((format: string) => {
    setSystemInfo((prev) => ({ ...prev, dateFormat: format }));
  }, []);

  const setTimeFormat = useCallback((format: string) => {
    setSystemInfo((prev) => ({ ...prev, timeFormat: format }));
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      systemInfo,
      toggleTheme,
      setLanguage,
      setDateFormat,
      setTimeFormat,
    }),
    [systemInfo, toggleTheme, setLanguage, setDateFormat, setTimeFormat]
  );

  if (!mounted) {
    return (
      <SettingsContext.Provider value={{ ...value, systemInfo: DEFAULT_SETTINGS }}>
        {children}
      </SettingsContext.Provider>
    );
  }

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}