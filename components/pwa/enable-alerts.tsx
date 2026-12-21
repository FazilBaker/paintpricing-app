"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, Check, Share } from "lucide-react";

import {
  removePushSubscriptionAction,
  savePushSubscriptionAction,
  sendTestPushAction,
} from "@/app/push-actions";

type State = "checking" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "working";

const DISMISS_KEY = "pp-alerts-dismissed-until";

function keyToBytes(base64url: string) {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export type AlertSupport = "on" | "off" | "denied" | "ios-install" | "unsupported";

/** Where this device stands on alerts, without asking for anything. */
export async function getAlertSupport(): Promise<AlertSupport> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub && Notification.permission === "granted" ? "on" : "off";
  } catch {
    return "off";
  }
}

/** Ask permission, subscribe this device and save it. Returns an error message, or null on success. */
export async function turnOnAlerts(publicKey: string): Promise<string | null> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return permission === "denied"
        ? "Alerts are blocked for this site. Allow notifications for app.paintpricing.com in your browser settings."
        : "Alerts weren't allowed. Try again and pick Allow.";
    }
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }));
    const saved = await savePushSubscriptionAction(sub.toJSON(), navigator.userAgent);
    return saved.ok ? null : saved.error;
  } catch (err) {
    console.error("[alerts] turn on failed", err);
    return "Couldn't turn alerts on in this browser. Try again, or use Chrome or Safari.";
  }
}

/**
 * Lets the painter turn on phone/desktop alerts: client opened a quote, client accepted, and the
 * day 2/5/10 follow-up nudges. Hidden entirely when the server has no push keys. The public key
 * comes from the server (lib/web-push.ts vapidPublicKey) so it can be derived, not hard-coded.
 */
export function EnableAlerts({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<State>("checking");
  const [message, setMessage] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (!publicKey) return;
    const until = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    setDismissed(until > Date.now());

    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!supported) {
      setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (sub && Notification.permission === "granted") {
          setState("on");
          // Keep the server copy in step (e.g. after the database was cleaned up).
          savePushSubscriptionAction(sub.toJSON(), navigator.userAgent).catch(() => {});
        } else {
          setState("off");
        }
      })
      .catch(() => setState("off"));
  }, [publicKey]);

  if (!publicKey || state === "checking" || state === "unsupported") return null;

  async function turnOn() {
    setMessage(null);
    setState("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey!) }));
      const saved = await savePushSubscriptionAction(sub.toJSON(), navigator.userAgent);
      if (!saved.ok) {
        setMessage(saved.error);
        setState("off");
        return;
      }
      setState("on");
      const test = await sendTestPushAction();
      setMessage(test.ok ? "Done. You should see a test alert now." : test.error);
    } catch (err) {
      console.error("[alerts] turn on failed", err);
      setMessage("Couldn't turn alerts on in this browser. Try again, or use Chrome or Safari.");
      setState("off");
    }
  }

  async function turnOff() {
    setMessage(null);
    setState("working");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await removePushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe();
      }
    } finally {
      setState("off");
    }
  }

  async function test() {
    setMessage(null);
    const res = await sendTestPushAction();
    setMessage(res.ok ? "Sent. Check your notifications." : res.error);
  }

  function notNow() {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + 14 * 24 * 60 * 60 * 1000));
    setDismissed(true);
  }

  // On: one quiet line, so it doesn't nag.
  if (state === "on") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 mb-4 text-sm">
        <span className="flex items-center gap-2 text-[var(--ink-2)]">
          <Check className="h-4 w-4" style={{ color: "var(--ok)" }} />
          Alerts are on for this device
          {message && <span className="text-[var(--muted)]">· {message}</span>}
        </span>
        <span className="flex gap-3">
          <button type="button" onClick={test} className="font-semibold text-[var(--navy-700)] hover:underline">
            Send a test
          </button>
          <button type="button" onClick={turnOff} className="text-[var(--muted)] hover:underline">
            Turn off
          </button>
        </span>
      </div>
    );
  }

  if (dismissed && state !== "working") return null;

  return (
    <div
      className="rounded-[var(--radius-lg)] border p-4 mb-4"
      style={{ borderColor: "var(--navy-500)", background: "var(--navy-50)" }}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--navy-700)", color: "white" }}>
          {state === "denied" ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-[15px]">Know the moment a client opens your quote</p>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Get a buzz when they open or accept it, and a nudge on day 2, 5 and 10 if they go quiet. No emails, just a
            notification on your phone.
          </p>

          {state === "ios-install" && (
            <p className="text-sm mt-3 rounded-[var(--radius)] bg-white border border-[var(--line)] px-3 py-2">
              On iPhone, add PaintPricing to your Home Screen first: tap <Share className="inline h-3.5 w-3.5 -mt-0.5" />{" "}
              Share, then <strong>Add to Home Screen</strong>. Open it from there and turn alerts on.
            </p>
          )}
          {state === "denied" && (
            <p className="text-sm mt-3 rounded-[var(--radius)] bg-white border border-[var(--line)] px-3 py-2">
              Alerts are blocked for this site. Allow notifications for app.paintpricing.com in your browser settings,
              then reload this page.
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {(state === "off" || state === "working") && (
              <button
                type="button"
                onClick={turnOn}
                disabled={state === "working"}
                className="min-h-[40px] rounded-[var(--radius)] px-4 text-sm font-semibold text-white disabled:opacity-60"
                style={{ background: "var(--navy-700)" }}
              >
                {state === "working" ? "Turning on..." : "Turn on alerts"}
              </button>
            )}
            <button type="button" onClick={notNow} className="text-sm text-[var(--muted)] hover:underline">
              Not now
            </button>
          </div>
          {message && <p className="text-sm mt-2 text-[var(--danger)]">{message}</p>}
        </div>
      </div>
    </div>
  );
}
