import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import en from './locales/en.json';
import hi from './locales/hi.json';
import te from './locales/te.json';
import ta from './locales/ta.json';
import ml from './locales/ml.json';
import kn from './locales/kn.json';

export type LanguageCode = 'en' | 'hi' | 'te' | 'ta' | 'ml' | 'kn';

export const LANGUAGE_OPTIONS: { code: LanguageCode; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'ml', label: 'മലയാളം (Malayalam)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' }
];

type TranslationDict = typeof en;

const DICTS: Record<LanguageCode, TranslationDict> = {
  en,
  hi,
  te,
  ta,
  ml,
  kn
};

const STORAGE_KEY = 'ruralcare_lang';

function isValidLang(value: unknown): value is LanguageCode {
  return value === 'en' || value === 'hi' || value === 'te' || value === 'ta' || value === 'ml' || value === 'kn';
}

function resolveKey(obj: Record<string, unknown>, keyPath: string): string | undefined {
  const parts = keyPath.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (typeof current === 'object' && current !== null && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

interface I18nContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isValidLang(saved) ? saved : 'en';
  });

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((lang: LanguageCode) => {
    setLanguageState(lang);
    localStorage.setItem(STORAGE_KEY, lang);
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const activeDict = DICTS[language] as unknown as Record<string, unknown>;
      const fallbackDict = DICTS.en as unknown as Record<string, unknown>;
      let template = resolveKey(activeDict, key) ?? resolveKey(fallbackDict, key) ?? key;
      if (vars) {
        for (const [varKey, varVal] of Object.entries(vars)) {
          template = template.replace(new RegExp(`\\{${varKey}\\}`, 'g'), String(varVal));
        }
      }
      return template;
    },
    [language]
  );

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>{children}</I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
