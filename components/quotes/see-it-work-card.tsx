"use client";

import { useEffect, useState } from "react";
import { Bell, Check, Copy, ExternalLink, Sparkles } from "lucide-react";

import { getAlertSupport, turnOnAlerts, type AlertSupport } from "@/components/pwa/enable-alerts";
import { track } from "@/lib/analytics";

const DONE_KEY = "pp-see-it-work-done";

type SeeItWorkCardProps = {
  shareUrl: string;
  customerName?: string;
  publicKey: string | null;
};

/**
 * The "show me it works" moment. Before a painter has sent anything, let them open their own quote
 * the way their client will and feel the "your client opened it" alert land, in under a minute.
 * Shown on a quote until the painter has done it once (remembered per browser) or dismisses it.
 */
export function SeeItWorkCard({ shareUrl, customerName, publicKey }: SeeItWorkCardProps) {
  const [hidden, setHidden] = useState(true);
  const [alerts, setAlerts] = useState<AlertSupport | "checking">("checking");
  const [alertError, setAlertError] = useState<string | null>(null);
  const [turningOn, setTurningOn] = useState(false);
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);

  const previewUrl = `${shareUrl}?preview=1`;
  const who = (customerName ?? "").trim().split(/\s+/)[0] || "your client";

  useEffect(() => {
    setHidden(localStorage.getItem(DONE_KEY) === "1");
    if (publicKey) getAlertSupport().then(setAlerts);
    else setAlerts("unsupported");
  }, [publicKey]);

  if (hidden) return null;

  function finish() {
    localStorage.setItem(DONE_KEY, "1");
    setHidden(true);
  }

  async function handleTurnOn() {
    if (!publicKey) return;
    setTurningOn(true);
    setAlertError(null);
    const err = await turnOnAlerts(publicKey);
    setTurningOn(false);
    if (err) setAlertError(err);
    else setAlerts("on");
  }

  function handleOpen() {
    track("preview_opened", { placement: "see_it_work", alerts: alerts === "on" });
    window.open(previewUrl, "_blank", "noopener");
    setOpened(true);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(previewUrl);
    } catch {
      // Older browsers: the link is on screen to copy by hand.
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const alertsOn = alerts === "on";
  const canAlert = alerts === "on" || alerts === "off";

  return (
    <div
      className="rounded-[var(--radius-lg)] border p-5 mb-4"
      style={{ borderColor: "var(--amber-500)", background: "var(--amber-50)", boxShadow: "var(--shadow-sm)" }}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--amber-500)", color: "#3B2300" }}>
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-[16px]">See it work in 30 seconds</p>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Open this quote the way {who} will. You&apos;ll get the same alert you get when {who} opens it for real.
          </p>

          <ol className="mt-4 space-y-3">
            {/* Step 1: alerts */}
            <li className="flex items-start gap-2.5 text-sm">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                style={{ background: alertsOn ? "var(--ok)" : "var(--navy-700)", color: "white" }}
              >
                {alertsOn ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : 1}
              </span>
              <div className="min-w-0 flex-1">
                {alertsOn ? (
                  <p className="font-medium pt-0.5">Alerts are on for this device</p>
                ) : canAlert ? (
                  <>
                    <p className="font-medium pt-0.5">Turn on alerts</p>
                    <button
                      type="button"
                      onClick={handleTurnOn}
                      disabled={turningOn}
                      className="mt-2 inline-flex min-h-[38px] items-center gap-2 rounded-[var(--radius)] px-3.5 text-sm font-semibold text-white disabled:opacity-60"
                      style={{ background: "var(--navy-700)" }}
                    >
                      <Bell className="h-4 w-4" /> {turningOn ? "Turning on..." : "Turn on alerts"}
                    </button>
                    {alertError && <p className="mt-1.5 text-[var(--danger)]">{alertError}</p>}
                  </>
                ) : alerts === "ios-install" ? (
                  <p className="pt-0.5">
                    On iPhone, alerts need the app on your Home Screen (Share, then Add to Home Screen). You can still
                    preview the quote below.
                  </p>
                ) : alerts === "denied" ? (
                  <p className="pt-0.5">
                    Alerts are blocked for this site in your browser settings. You can still preview the quote below.
                  </p>
                ) : (
                  <p className="pt-0.5 text-[var(--muted)]">Alerts aren&apos;t available in this browser. Preview the quote below.</p>
                )}
              </div>
            </li>

            {/* Step 2: open as the client */}
            <li className="flex items-start gap-2.5 text-sm">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                style={{ background: opened ? "var(--ok)" : "var(--navy-700)", color: "white" }}
              >
                {opened ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : 2}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium pt-0.5">Open it as {who}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleOpen}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-[var(--radius)] px-3.5 text-sm font-semibold"
                    style={{ background: "var(--amber-500)", color: "#3B2300" }}
                  >
                    <ExternalLink className="h-4 w-4" /> Open as my client
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-[var(--radius)] border border-[var(--line)] bg-white px-3.5 text-sm font-semibold"
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied ? "Copied" : "Copy link for my phone"}
                  </button>
                </div>
              </div>
            </li>

            {/* Step 3: what happened */}
            {opened && (
              <li className="flex items-start gap-2.5 text-sm">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold" style={{ background: "var(--navy-700)", color: "white" }}>
                  3
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  {alertsOn ? (
                    <p>
                      <span className="font-medium">Check your notifications.</span> That&apos;s the alert you&apos;ll get
                      when {who} opens the real link. The quote stays &quot;Not sent&quot; because previews don&apos;t count.
                    </p>
                  ) : (
                    <p>
                      <span className="font-medium">That&apos;s what {who} sees.</span> Turn on alerts above to get a buzz
                      the moment they open it for real.
                    </p>
                  )}
                  <button type="button" onClick={finish} className="mt-2 font-semibold text-[var(--navy-700)] hover:underline">
                    Got it, hide this
                  </button>
                </div>
              </li>
            )}
          </ol>

          {!opened && (
            <button type="button" onClick={finish} className="mt-3 text-sm text-[var(--muted)] hover:underline">
              Not now
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
