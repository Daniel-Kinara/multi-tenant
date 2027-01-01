"use client";

import { useCallback, useEffect, useState } from "react";

type BookingInfo = {
  reference: string;
  customerName: string;
  serviceName: string;
  serviceSlug: string;
  staffId: string;
  staffName: string;
  startsAt: string;
  endsAt: string;
  customerTimezone: string;
  providerTimezone: string;
  priceMinor: number;
  depositAmountMinor: number;
  currency: string;
  status: string;
  depositStatus: string;
  cancellationNoticeHours: number;
  cancellationPolicy: string;
};
type Slot = { startsAt: string; endsAt: string; staffIds: string[] };

export function BookingPortal({ tenantSlug, reference }: { tenantSlug: string; reference: string }) {
  const [token, setToken] = useState("");
  const [info, setInfo] = useState<BookingInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);

  const load = useCallback(async (accessToken: string): Promise<BookingInfo> => {
    const response = await fetch(`/api/tenants/${encodeURIComponent(tenantSlug)}/bookings/${encodeURIComponent(reference)}?token=${encodeURIComponent(accessToken)}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Booking link is invalid.");
    setInfo(result as BookingInfo);
    return result as BookingInfo;
  }, [reference, tenantSlug]);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("token") ?? "";
    const accessToken = fromUrl || sessionStorage.getItem(`booking-token:${reference}`) || "";
    if (!accessToken) { setError("Open the private booking link from your confirmation page or email."); return; }
    setToken(accessToken);
    const paidReturn = new URLSearchParams(window.location.search).has("paid");
    void (async () => {
      try {
        let current = await load(accessToken);
        for (let attempt = 0; paidReturn && current.status === "PENDING_DEPOSIT" && attempt < 8; attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
          current = await load(accessToken);
        }
      } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load your booking."); }
    })();
    if (fromUrl) {
      sessionStorage.setItem(`booking-token:${reference}`, fromUrl);
      window.history.replaceState({}, "", `/booking/${encodeURIComponent(reference)}`);
    }
  }, [load, reference, tenantSlug]);

  useEffect(() => {
    if (!date || !info) { setSlots([]); setSelectedSlot(null); return; }
    const timezone = info.customerTimezone;
    const query = new URLSearchParams({ service: info.serviceSlug, from: date, through: date, timezone });
    const controller = new AbortController();
    fetch(`/api/tenants/${encodeURIComponent(tenantSlug)}/availability?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "Could not load availability."); setSlots(data.slots as Slot[]); })
      .catch((reason: unknown) => { if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(reason instanceof Error ? reason.message : "Could not load availability."); });
    return () => controller.abort();
  }, [date, info, tenantSlug]);

  async function action(body: Record<string, string>) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/tenants/${encodeURIComponent(tenantSlug)}/bookings/${encodeURIComponent(reference)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, token }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update your booking.");
      await load(token);
      setDate(""); setSelectedSlot(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update your booking."); }
    finally { setBusy(false); }
  }

  if (error && !info) return <div role="alert" className="rounded-2xl border border-line bg-white p-6 text-sm text-muted">{error}</div>;
  if (!info) return <div className="rounded-2xl border border-line bg-white p-6 text-sm text-muted">Loading booking details…</div>;
  const format = (value: string, timezone: string) => new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short", timeZone: timezone }).format(new Date(value));
  const active = info.status === "CONFIRMED";

  return <div className="space-y-5"><section className="rounded-3xl border border-line bg-white p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{info.serviceName}</h2><p className="mt-1 text-sm text-muted">with {info.staffName} · {info.customerName}</p></div><span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-strong">{info.status.toLowerCase().replaceAll("_", " ")}</span></div><div className="mt-6 grid gap-3 rounded-2xl bg-canvas p-4 sm:grid-cols-2"><div><p className="text-xs font-medium uppercase tracking-wide text-muted">Your local time</p><p className="mt-1 text-sm font-semibold">{format(info.startsAt, info.customerTimezone)}</p><p className="mt-1 text-xs text-muted">{info.customerTimezone}</p></div><div><p className="text-xs font-medium uppercase tracking-wide text-muted">Provider time</p><p className="mt-1 text-sm font-semibold">{format(info.startsAt, info.providerTimezone)}</p><p className="mt-1 text-xs text-muted">{info.providerTimezone}</p></div></div><div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5 text-sm"><div><p className="text-muted">Deposit · {info.depositStatus.toLowerCase()}</p><p className="mt-1 font-semibold">{new Intl.NumberFormat("en", { style: "currency", currency: info.currency }).format(info.depositAmountMinor / 100)}</p></div><a className="focus-ring rounded-xl border border-line px-4 py-2.5 font-medium hover:bg-canvas" href={`/api/tenants/${encodeURIComponent(tenantSlug)}/bookings/${encodeURIComponent(reference)}/ics?token=${encodeURIComponent(token)}`}>Download calendar invite</a></div></section>
    {active && <section className="rounded-3xl border border-line bg-white p-6"><h2 className="font-semibold">Manage appointment</h2><p className="mt-1 text-sm text-muted">{info.cancellationPolicy || `Cancel at least ${info.cancellationNoticeHours} hours ahead for a deposit refund.`}</p><div className="mt-5 grid gap-5 sm:grid-cols-2"><div><label className="block text-sm font-medium">Reschedule date<input type="date" value={date} min={new Intl.DateTimeFormat("en-CA", { timeZone: info.customerTimezone }).format(new Date())} onChange={(event) => setDate(event.target.value)} className="focus-ring mt-2 w-full rounded-xl border border-line px-3 py-2.5" /></label>{slots.length > 0 && <div className="mt-3 grid grid-cols-2 gap-2">{slots.map((slot) => { const chosen = slot.startsAt === selectedSlot?.startsAt; return <button key={slot.startsAt} type="button" onClick={() => setSelectedSlot(slot)} aria-pressed={chosen} className={`focus-ring rounded-lg border px-2 py-2 text-xs ${chosen ? "border-brand bg-brand-soft text-brand-strong" : "border-line hover:bg-canvas"}`}>{new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: info.customerTimezone }).format(new Date(slot.startsAt))}</button>; })}</div>}<button type="button" disabled={busy || !selectedSlot} onClick={() => selectedSlot && void action({ action: "reschedule", startsAt: selectedSlot.startsAt, staffId: selectedSlot.staffIds[0] })} className="focus-ring mt-3 w-full rounded-xl bg-brand-strong px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Reschedule"}</button></div><div className="rounded-2xl border border-line p-4"><p className="text-sm font-medium">Cancel appointment</p><p className="mt-1 text-xs leading-5 text-muted">Refund eligibility follows the cancellation cutoff above.</p><button type="button" disabled={busy} onClick={() => { if (window.confirm("Cancel this appointment?")) void action({ action: "cancel" }); }} className="focus-ring mt-4 w-full rounded-xl border border-line px-4 py-2.5 text-sm font-semibold hover:bg-canvas disabled:opacity-50">Cancel booking</button></div></div></section>}
    {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
  </div>;
}
