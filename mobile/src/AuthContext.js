import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, loadTokens, saveTokens, clearTokens, getRefreshToken, setSessionExpiredHandler } from './api';
import { connectSocket, disconnectSocket } from './socket';

const AuthContext = createContext(null);

// The hosted API sleeps when idle and can take up to a minute to answer the first request.
const WAKE_UP_MS = 60000;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // Rider / driver mode for the home screen (an account can hold both roles)
  const [mode, setMode] = useState('rider');

  const refreshUser = useCallback(async () => {
    const { user: me } = await api('/api/users/me', { timeoutMs: WAKE_UP_MS });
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
        // api() already clears the session on 401. Keep it when the server is only unreachable.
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

  const login = async (email, password) => startSession(await api('/api/auth/login', { method: 'POST', body: { email, password }, timeoutMs: WAKE_UP_MS }));
  const register = async (form) => startSession(await api('/api/auth/register', { method: 'POST', body: form, timeoutMs: WAKE_UP_MS }));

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
