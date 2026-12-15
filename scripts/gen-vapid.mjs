// Generates a VAPID key pair for Web Push (run once: node scripts/gen-vapid.mjs).
// Public key → GitHub variable VITE_VAPID_PUBLIC_KEY and Supabase secret VAPID_PUBLIC_KEY.
// Private key → Supabase secret VAPID_PRIVATE_KEY only. Never commit it.
import { generateKeyPairSync } from 'node:crypto';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pub = publicKey.export({ format: 'jwk' });
const priv = privateKey.export({ format: 'jwk' });
const b64u = (b) => Buffer.from(b).toString('base64url');
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]);
console.log('VAPID_PUBLIC_KEY=' + b64u(raw));
console.log('VAPID_PRIVATE_KEY=' + priv.d);
