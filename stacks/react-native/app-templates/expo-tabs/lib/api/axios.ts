import axios from 'axios';

const baseURL = process.env['EXPO_PUBLIC_API_URL'] ?? '';

export const api = axios.create({
  baseURL,
  allowAbsoluteUrls: false,
  timeout: 15_000,
  maxContentLength: 10_000_000,
  maxBodyLength: 10_000_000,
  maxRedirects: 0,
  headers: { Accept: 'application/json' },
});

api.interceptors.request.use((config) => {
  if (config.url && /^(?:https?:)?\/\//i.test(config.url)) {
    throw new Error(`Blocked absolute URL on mobile API client: ${config.url}`);
  }
  return config;
});
