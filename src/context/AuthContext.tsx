/* eslint-disable react-refresh/only-export-components */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';
import Cookies from 'js-cookie';
import { api, getErrorMessage } from '../lib/api';
import type { User } from '../types';

export interface SignupData {
  email: string;
  password: string;
  username: string;
  firstName: string;
  lastName: string;
}

interface AuthContextType {
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  signup: (userData: SignupData) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  updateUser: (updates: Partial<User>) => void;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    Cookies.remove('token');
    setUser(null);
  }, []);

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  // Clear the local session whenever the API reports an expired/invalid token.
  useEffect(() => {
    const interceptor = api.interceptors.response.use(
      (response) => response,
      (error) => {
        if (error?.response?.status === 401) {
          clearSession();
        }
        return Promise.reject(error);
      }
    );

    return () => {
      api.interceptors.response.eject(interceptor);
    };
  }, [clearSession]);

  const refreshUser = useCallback(async () => {
    const token = Cookies.get('token');
    if (!token) {
      setUser(null);
      return;
    }

    const response = await api.get<{ user: User }>('/auth/me');
    setUser(response.data.user);
  }, []);

  // Restore the session on first load.
  useEffect(() => {
    const token = Cookies.get('token');
    if (!token) {
      setLoading(false);
      return;
    }

    api
      .get<{ user: User }>('/auth/me')
      .then((response) => setUser(response.data.user))
      .catch(() => {
        Cookies.remove('token');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    try {
      const response = await api.post<{ token: string; user: User }>('/auth/login', {
        email,
        password,
      });

      Cookies.set('token', response.data.token, { expires: 7, sameSite: 'lax' });
      setUser(response.data.user);
    } catch (error) {
      throw new Error(getErrorMessage(error, 'Login failed'));
    }
  }, []);

  const signup = useCallback(async (userData: SignupData) => {
    try {
      const response = await api.post<{ token: string; user: User }>('/auth/signup', userData);

      Cookies.set('token', response.data.token, { expires: 7, sameSite: 'lax' });
      setUser(response.data.user);
    } catch (error) {
      throw new Error(getErrorMessage(error, 'Signup failed'));
    }
  }, []);

  const updateUser = useCallback((updates: Partial<User>) => {
    setUser((previous) => (previous ? { ...previous, ...updates } : previous));
  }, []);

  const value = useMemo(
    () => ({
      user,
      login,
      signup,
      logout,
      refreshUser,
      updateUser,
      loading,
    }),
    [user, login, signup, logout, refreshUser, updateUser, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
