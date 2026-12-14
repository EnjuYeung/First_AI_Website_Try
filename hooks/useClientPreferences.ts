import { useEffect, useState } from 'react';
import { ClientPreferences } from '../types';

const LANGUAGE_KEY = 'subm.language';
const THEME_KEY = 'subm.theme';
const COLOR_THEME_KEY = 'subm.colorTheme';

const readLanguage = (): ClientPreferences['language'] => {
  if (typeof window === 'undefined') return 'zh';
  try {
    const value = window.localStorage.getItem(LANGUAGE_KEY);
    return value === 'en' || value === 'zh' ? value : 'zh';
  } catch {
    return 'zh';
  }
};

const readTheme = (): ClientPreferences['theme'] => {
  if (typeof window === 'undefined') return 'system';
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  } catch {
    return 'system';
  }
};

const readColorTheme = (): ClientPreferences['colorTheme'] => {
  if (typeof window === 'undefined') return 'orange';
  try {
    const value = window.localStorage.getItem(COLOR_THEME_KEY);
    return value === 'default' || value === 'blue' || value === 'violet' || value === 'rose' ? value : 'orange';
  } catch {
    return 'orange';
  }
};

export const useClientPreferences = () => {
  const [language, setLanguage] = useState<ClientPreferences['language']>(readLanguage);
  const [theme, setTheme] = useState<ClientPreferences['theme']>(readTheme);
  const [colorTheme, setColorTheme] = useState<ClientPreferences['colorTheme']>(readColorTheme);

  useEffect(() => {
    try {
      window.localStorage.setItem(LANGUAGE_KEY, language);
    } catch {
      // Keep the preference in memory if storage is unavailable.
    }
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  }, [language]);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Keep the preference in memory if storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLOR_THEME_KEY, colorTheme);
    } catch {
      // Keep the preference in memory if storage is unavailable.
    }
  }, [colorTheme]);

  return { language, setLanguage, theme, setTheme, colorTheme, setColorTheme };
};
