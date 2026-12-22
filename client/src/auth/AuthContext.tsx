import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, type User } from '../api/client';
import { type LanguageCode, useI18n } from '../i18n';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<User>;
  register: (payload: Parameters<typeof api.register>[0]) => Promise<User>;
  logout: () => Promise<void>;
  changeLanguage: (lang: LanguageCode) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { setLanguage } = useI18n();

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.getMe();
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await api.login(identifier, password);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (payload: Parameters<typeof api.register>[0]) => {
    const res = await api.register(payload);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
  }, []);

  const changeLanguage = useCallback(
    async (lang: LanguageCode) => {
      setLanguage(lang);
      if (user) {
        try {
          await api.updateLanguage(lang);
        } catch {
          // Local storage remains updated even if offline
        }
      }
    },
    [setLanguage, user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, refreshUser, login, register, logout, changeLanguage }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
