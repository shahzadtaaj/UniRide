import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, loadTokens, saveTokens, clearTokens, getRefreshToken, setSessionExpiredHandler } from './api';
import { connectSocket, disconnectSocket } from './socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // Rider / driver mode for the home screen (an account can hold both roles)
  const [mode, setMode] = useState('rider');

  const refreshUser = useCallback(async () => {
    const { user: me } = await api('/api/users/me');
    setUser(me);
    return me;
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      disconnectSocket();
      setUser(null);
    });
    (async () => {
      try {
        if (await loadTokens()) {
          await refreshUser();
          connectSocket();
        }
      } catch {
        await clearTokens();
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshUser]);

  const startSession = async (data) => {
    await saveTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    connectSocket();
    return data;
  };

  const login = async (email, password) => startSession(await api('/api/auth/login', { method: 'POST', body: { email, password } }));
  const register = async (form) => startSession(await api('/api/auth/register', { method: 'POST', body: form }));

  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', body: { refreshToken: getRefreshToken() } });
    } catch {}
    await clearTokens();
    disconnectSocket();
    setUser(null);
    setMode('rider');
  };

  return (
    <AuthContext.Provider value={{ user, setUser, loading, login, register, logout, refreshUser, mode, setMode }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
