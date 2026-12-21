// Optional: the app derives its push keys from SUPABASE_SERVICE_ROLE_KEY by default (lib/web-push.ts).
// Use this only to pin a fixed pair. Prints a fresh VAPID key pair; put the output in Vercel env vars:
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY  (public, baked into the client build)
//   VAPID_PRIVATE_KEY             (secret, server only, never commit it)
// Changing keys later means every painter has to turn alerts on again.
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = privateKey.export({ format: "jwk" });
const raw = (s) => Buffer.from(s, "base64url");
const b64url = (b) => Buffer.from(b).toString("base64url");
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${b64url(Buffer.concat([Buffer.from([4]), raw(jwk.x), raw(jwk.y)]))}`);
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`);
