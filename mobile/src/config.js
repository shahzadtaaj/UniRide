import Constants from 'expo-constants';

/**
 * Backend URL.
 * 1. EXPO_PUBLIC_API_URL from mobile/.env (e.g. https://uniride-api.onrender.com) wins.
 * 2. Otherwise, during development we reuse the IP of the computer running `npx expo start`
 *    so a phone on the same Wi-Fi reaches the API on port 5000.
 */
function resolveApiUrl() {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return host ? `http://${host}:5000` : 'http://localhost:5000';
}

export const API_URL = resolveApiUrl();
