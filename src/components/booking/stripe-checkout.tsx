"use client";

import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";

function PaymentForm({ reference }: { reference: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true); setError("");
    const result = await stripe.confirmPayment({ elements, confirmParams: { return_url: `${window.location.origin}/booking/${encodeURIComponent(reference)}?paid=1` }, redirect: "if_required" });
    if (result.error) { setError(result.error.message ?? "Payment could not be completed."); setBusy(false); return; }
    window.location.assign(`/booking/${encodeURIComponent(reference)}?paid=1`);
  }

  return <form onSubmit={submit} className="rounded-3xl border border-line bg-white p-5 sm:p-7"><PaymentElement options={{ layout: "tabs" }} />{error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}<button disabled={!stripe || busy} className="focus-ring mt-6 w-full rounded-xl bg-brand-strong px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Processing…" : "Pay deposit"}</button><p className="mt-3 text-center text-xs text-muted">Card details are sent directly to Stripe.</p></form>;
}

export function StripeCheckout({ reference, publishableKey }: { reference: string; publishableKey: string }) {
  const [clientSecret, setClientSecret] = useState("");
  const [missing, setMissing] = useState(false);
  const stripePromise = useMemo(() => publishableKey ? loadStripe(publishableKey) : null, [publishableKey]);
  useEffect(() => {
    const secret = sessionStorage.getItem(`booking-payment:${reference}`) ?? "";
    setClientSecret(secret);
    setMissing(!secret || !publishableKey);
  }, [publishableKey, reference]);
  if (missing) return <div role="alert" className="rounded-2xl border border-line bg-white p-6 text-sm text-muted">This payment link has expired or payment setup is incomplete. Return to the service page to choose another time.</div>;
  if (!clientSecret || !stripePromise) return <div className="rounded-2xl border border-line bg-white p-6 text-sm text-muted">Preparing secure payment form…</div>;
  return <Elements stripe={stripePromise} options={{ clientSecret, appearance: { theme: "stripe" } }}><PaymentForm reference={reference} /></Elements>;
}
