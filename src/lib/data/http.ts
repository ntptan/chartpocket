import { ProviderError } from './DataProvider';

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ProviderError('Cannot reach the data server. Check your connection.', 'network');
  }
  if (res.ok) return (await res.json()) as T;
  if (res.status === 401 || res.status === 403) throw new ProviderError('API key was rejected. Check Settings.', 'auth');
  if (res.status === 404 || res.status === 400) throw new ProviderError('Symbol not found.', 'notfound');
  if (res.status === 429 || res.status === 418) throw new ProviderError('Too many requests — please wait a moment.', 'ratelimit');
  if (res.status === 451) throw new ProviderError('This data server is blocked in your region. Change the base URL in Settings.', 'network');
  throw new ProviderError(`Data server error (${res.status}).`, 'network');
}
