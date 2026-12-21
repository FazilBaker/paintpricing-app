"use client";

import { useEffect, useState } from "react";

import { decodeHandoff, storeHandoff } from "@/lib/calc-handoff";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { track } from "@/lib/analytics";

/**
 * Landing point for the free calculator's "Send this as a branded PDF" button.
 * The estimate arrives in the URL hash (#d=...), which browsers never send to a
 * server. It is kept in localStorage so it survives sign-up, then the builder
 * turns it into line items at the painter's own rates.
 */
export default function FromCalcPage() {
  const [message, setMessage] = useState("Bringing your estimate over...");

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const handoff = decodeHandoff(params.get("d") ?? "");
    if (handoff) {
      storeHandoff(handoff);
      track("calc_handoff_received", {
        rooms: handoff.rooms.length,
        surfaces: handoff.surfaces.length,
      });
    }

    const go = (path: string) => window.location.replace(path);
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      go("/signup?from_calc=1");
      return;
    }
    supabase.auth
      .getUser()
      .then(({ data }: { data: { user: unknown } }) => go(data.user ? "/quotes/new" : "/signup?from_calc=1"))
      .catch(() => {
        setMessage("Taking you to sign up...");
        go("/signup?from_calc=1");
      });
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <p className="text-sm text-[var(--muted)]">{message}</p>
    </main>
  );
}
