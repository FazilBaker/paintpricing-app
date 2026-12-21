import "server-only";

import {
  createCipheriv,
  createHash,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
} from "node:crypto";

/*
 * Browser push with no third-party library: VAPID (RFC 8292) to prove the message comes from us,
 * and aes128gcm payload encryption (RFC 8291) so only the painter's browser can read it. The push
 * services (Google FCM, Apple, Mozilla) are free and are what every browser uses; there is no
 * account, no sending reputation and nothing to get flagged.
 *
 * Keys: by default the VAPID key pair is derived from SUPABASE_SERVICE_ROLE_KEY with HKDF, so no
 * extra secret has to be stored anywhere. The derived key can't be turned back into the service
 * key. If that secret is ever rotated the push key changes too, and painters have to turn alerts
 * on again (the app re-subscribes them on their next visit if their browser allows it).
 *
 * To pin the keys instead, set both NEXT_PUBLIC_VAPID_PUBLIC_KEY (65-byte uncompressed P-256 public
 * key, base64url) and VAPID_PRIVATE_KEY (32-byte scalar, base64url); generate a pair with
 * `node scripts/generate-vapid-keys.mjs`.
 */

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };

export type PushMessage = {
  title: string;
  body: string;
  /** Where tapping the notification goes, relative to the app. */
  url: string;
  /** Same tag replaces an earlier notification instead of stacking. */
  tag?: string;
};

export type PushResult = { ok: true } | { ok: false; gone: boolean; status?: number; error?: string };

const SUBJECT = "mailto:contact@paintpricing.com";

export function b64urlEncode(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

// P-256 group order: a private scalar must be in [1, n-1].
const P256_ORDER = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");

let cachedKeys: { publicKey: string; privateKey: string } | null | undefined;

/** Derive a stable P-256 key pair from a server secret (deterministic, one-way). */
export function deriveVapidKeys(secret: string): { publicKey: string; privateKey: string } {
  for (let counter = 0; counter < 100; counter++) {
    const d = Buffer.from(
      hkdfSync("sha256", Buffer.from(secret), Buffer.from("paintpricing-web-push"), Buffer.from(`vapid-p256-v1:${counter}`), 32),
    );
    const n = BigInt(`0x${d.toString("hex")}`);
    if (n === BigInt(0) || n >= P256_ORDER) continue;
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(d);
    return { publicKey: b64urlEncode(ecdh.getPublicKey()), privateKey: b64urlEncode(d) };
  }
  throw new Error("Could not derive a VAPID key");
}

/** The VAPID key pair in use, or null when push can't be configured on this server. */
export function getVapidKeys(): { publicKey: string; privateKey: string } | null {
  if (cachedKeys !== undefined) return cachedKeys;
  const pinnedPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const pinnedPrivate = process.env.VAPID_PRIVATE_KEY;
  if (pinnedPublic && pinnedPrivate) {
    cachedKeys = { publicKey: pinnedPublic, privateKey: pinnedPrivate };
  } else if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    cachedKeys = deriveVapidKeys(process.env.SUPABASE_SERVICE_ROLE_KEY);
  } else {
    cachedKeys = null;
  }
  return cachedKeys;
}

/** Public half, safe to send to the browser. */
export function vapidPublicKey(): string | null {
  return getVapidKeys()?.publicKey ?? null;
}

export function isPushConfigured(): boolean {
  return getVapidKeys() !== null;
}

/** Short fingerprint of the public key, for checking which key a deploy uses without exposing anything. */
export function vapidKeyFingerprint(): string | null {
  const pub = vapidPublicKey();
  return pub ? createHash("sha256").update(pub).digest("hex").slice(0, 8) : null;
}

/** ES256 JWT for the push service at `audience` (scheme + host of the endpoint). */
export function vapidJwt(audience: string, publicKey: string, privateKey: string, now = Date.now()): string {
  const pub = b64urlDecode(publicKey);
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: privateKey,
      x: b64urlEncode(pub.subarray(1, 33)),
      y: b64urlEncode(pub.subarray(33, 65)),
    },
    format: "jwk",
  });
  const header = b64urlEncode(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(
    Buffer.from(JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 60 * 60, sub: SUBJECT })),
  );
  const unsigned = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
  return `${unsigned}.${b64urlEncode(signature)}`;
}

/**
 * RFC 8291 aes128gcm encryption of `payload` for one subscription. `salt` and `serverKeys` are only
 * passed in by tests; real sends use fresh random values every time.
 */
export function encryptPayload(
  payload: Buffer,
  sub: { p256dh: string; auth: string },
  opts?: { salt?: Buffer; serverPrivateKey?: Buffer },
): Buffer {
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  const salt = opts?.salt ?? randomBytes(16);

  const ecdh = createECDH("prime256v1");
  if (opts?.serverPrivateKey) ecdh.setPrivateKey(opts.serverPrivateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // 65 bytes, uncompressed
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  // Single record: payload, then the 0x02 "last record" delimiter.
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, encrypted]);
}

/** Send one notification. `gone` means the browser unsubscribed and the row should be deleted. */
export async function sendPush(sub: PushSubscriptionKeys, message: PushMessage): Promise<PushResult> {
  const keys = getVapidKeys();
  if (!keys) return { ok: false, gone: false, error: "VAPID keys not configured" };
  const { publicKey, privateKey } = keys;

  let audience: string;
  try {
    const u = new URL(sub.endpoint);
    if (u.protocol !== "https:") return { ok: false, gone: true, error: "endpoint is not https" };
    audience = `${u.protocol}//${u.host}`;
  } catch {
    return { ok: false, gone: true, error: "bad endpoint" };
  }

  try {
    const body = encryptPayload(Buffer.from(JSON.stringify(message)), sub);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${vapidJwt(audience, publicKey, privateKey)}, k=${publicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(24 * 60 * 60),
        Urgency: "normal",
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status >= 200 && res.status < 300) return { ok: true };
    const gone = res.status === 404 || res.status === 410;
    const text = await res.text().catch(() => "");
    return { ok: false, gone, status: res.status, error: text.slice(0, 200) };
  } catch (err) {
    return { ok: false, gone: false, error: err instanceof Error ? err.message : String(err) };
  }
}
