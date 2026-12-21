"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { PayPalButtons, PayPalScriptProvider } from "@paypal/react-paypal-js";

/**
 * Loads the PayPal SDK once for the whole billing page. Each plan card used to
 * carry its own provider, and with two on one page only the first rendered its
 * buttons, so the Yearly card showed nothing to click.
 */
export function PayPalProvider({ clientId, children }: { clientId: string; children: ReactNode }) {
  const options = useMemo(
    () => ({
      clientId,
      vault: true,
      intent: "subscription",
    }),
    [clientId],
  );

  return <PayPalScriptProvider options={options}>{children}</PayPalScriptProvider>;
}

type PayPalSubscribeButtonProps = {
  cycle: "monthly" | "yearly";
  planId?: string;
  userId: string;
};

/** Must be rendered inside <PayPalProvider>. */
export function PayPalSubscribeButton({ cycle, planId, userId }: PayPalSubscribeButtonProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <div className="space-y-3">
      <PayPalButtons
        style={{
          layout: "vertical",
          shape: "pill",
          label: "subscribe",
        }}
        createSubscription={
          !planId
            ? undefined
            : (_, actions) =>
                actions.subscription.create({
                  plan_id: planId,
                  custom_id: `${userId}:${cycle}`,
                })
        }
        onApprove={async (data) => {
          startTransition(async () => {
            const response = await fetch("/api/paypal/activate-subscription", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                subscriptionID: data.subscriptionID,
                cycle,
              }),
            });

            if (response.ok) {
              window.location.href = "/dashboard";
              return;
            }

            const result = await response.json();
            setMessage(result.error || "Subscription activation failed. Please contact support.");
          });
        }}
      />
      {isPending ? (
        <p className="text-sm text-[var(--muted)]">
          Confirming your payment and unlocking the dashboard...
        </p>
      ) : null}
      {message ? <p className="text-sm text-[var(--danger)]">{message}</p> : null}
    </div>
  );
}
