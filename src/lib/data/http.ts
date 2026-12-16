import { ProviderError } from './DataProvider';

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ProviderError('ติดต่อเซิร์ฟเวอร์ข้อมูลไม่ได้ ตรวจสอบอินเทอร์เน็ต', 'network');
  }
  if (res.ok) return (await res.json()) as T;
  if (res.status === 401 || res.status === 403) throw new ProviderError('API key ไม่ถูกต้อง ตรวจสอบในหน้าตั้งค่า', 'auth');
  if (res.status === 404 || res.status === 400) throw new ProviderError('ไม่พบชื่อนี้', 'notfound');
  if (res.status === 429 || res.status === 418) throw new ProviderError('เรียกข้อมูลถี่เกินไป รอสักครู่', 'ratelimit');
  if (res.status === 451) throw new ProviderError('เซิร์ฟเวอร์นี้ถูกบล็อกในพื้นที่ของคุณ เปลี่ยน URL ในหน้าตั้งค่า', 'network');
  throw new ProviderError(`เซิร์ฟเวอร์ข้อมูลผิดพลาด (${res.status})`, 'network');
}
