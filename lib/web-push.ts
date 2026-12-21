import "server-only";

import {
  createCipheriv,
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
 * Keys: NEXT_PUBLIC_VAPID_PUBLIC_KEY is the uncompressed P-256 public key (65 bytes, base64url),
 * VAPID_PRIVATE_KEY is its private scalar (32 bytes, base64url). Generate a pair with
 * `node scripts/generate-vapid-keys.mjs`. Without both, every send is skipped and logged once.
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

export function vapidPublicKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null;
}

export function isPushConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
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
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return { ok: false, gone: false, error: "VAPID keys not configured" };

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
