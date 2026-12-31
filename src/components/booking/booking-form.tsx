"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

const formSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(160),
  email: z.string().trim().email("Enter a valid email.").max(254),
  phoneE164: z.string().trim().refine((value) => value === "" || /^\+[1-9][0-9]{7,14}$/.test(value), "Use international format, for example +14155552671."),
});
type FormValues = z.infer<typeof formSchema>;
type Slot = { startsAt: string; endsAt: string; staffIds: string[]; customerLocalStart: string };

export function BookingForm({ tenantSlug, serviceSlug }: { tenantSlug: string; serviceSlug: string }) {
  const [timezone, setTimezone] = useState("UTC");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const today = useMemo(() => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date()), [timezone]);
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: { name: "", email: "", phoneE164: "" } });

  useEffect(() => {
    setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  }, []);

  useEffect(() => {
    if (!date) { setSlots([]); setSelected(null); return; }
    const controller = new AbortController();
    setLoadingSlots(true);
    setNotice("");
    const query = new URLSearchParams({ service: serviceSlug, from: date, through: date, timezone });
    fetch(`/api/tenants/${encodeURIComponent(tenantSlug)}/availability?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not load times.");
        setSlots(result.slots as Slot[]);
      })
      .catch((error: unknown) => { if (!(error instanceof DOMException && error.name === "AbortError")) setNotice(error instanceof Error ? error.message : "Could not load times."); })
      .finally(() => { if (!controller.signal.aborted) setLoadingSlots(false); });
    return () => controller.abort();
  }, [date, serviceSlug, tenantSlug, timezone]);

  async function submit(values: FormValues) {
    if (!selected) { setNotice("Choose an available time first."); return; }
    setSubmitting(true); setNotice("");
    const idempotencyKey = crypto.randomUUID();
    try {
      const response = await fetch(`/api/tenants/${encodeURIComponent(tenantSlug)}/bookings`, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ serviceSlug, staffId: selected.staffIds[0], startsAt: selected.startsAt,
          customerTimezone: timezone, name: values.name, email: values.email, phoneE164: values.phoneE164,
          idempotencyKey, intakeAnswers: {} }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not reserve this appointment.");
      sessionStorage.setItem(`booking-token:${result.bookingReference}`, result.accessToken);
      if (result.clientSecret) {
        sessionStorage.setItem(`booking-payment:${result.bookingReference}`, result.clientSecret);
        window.location.assign(`/book/${encodeURIComponent(serviceSlug)}/checkout?reference=${encodeURIComponent(result.bookingReference)}`);
      } else window.location.assign(`/booking/${encodeURIComponent(result.bookingReference)}?token=${encodeURIComponent(result.accessToken)}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not reserve this appointment.");
    } finally { setSubmitting(false); }
  }

  return <div className="rounded-3xl border border-line bg-white p-5 shadow-sm sm:p-7"><div className="flex items-start justify-between gap-4"><div><h2 className="text-lg font-semibold">Choose a time</h2><p className="mt-1 text-sm text-muted">Times shown in {timezone}.</p></div><span className="rounded-xl bg-canvas px-3 py-2 text-xs font-medium">10 minute checkout hold</span></div>
    <label className="mt-6 block text-sm font-medium">Appointment date<input aria-label="Appointment date" type="date" min={today} value={date} onChange={(event) => setDate(event.target.value)} className="focus-ring mt-2 block w-full rounded-xl border border-line bg-white px-3 py-3 text-sm" /></label>
    <div className="mt-4"><p className="text-sm font-medium">Available times</p>{loadingSlots ? <p className="mt-3 text-sm text-muted">Checking availability…</p> : slots.length ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">{slots.map((slot) => { const time = new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: timezone }).format(new Date(slot.startsAt)); const active = selected?.startsAt === slot.startsAt; return <button key={slot.startsAt} type="button" aria-pressed={active} onClick={() => setSelected(slot)} className={`focus-ring rounded-xl border px-3 py-3 text-sm font-medium transition-colors ${active ? "border-brand-strong bg-emerald-50 text-brand-strong" : "border-line hover:bg-canvas"}`}>{time}</button>; })}</div> : <p className="mt-3 text-sm text-muted">{date ? "No times are open for this date. Try another day." : "Choose a date to see available times."}</p>}</div>
    <form onSubmit={form.handleSubmit(submit)} className="mt-7 space-y-4 border-t border-line pt-6"><h3 className="font-semibold">Your details</h3><label className="block text-sm font-medium">Name<input autoComplete="name" {...form.register("name")} className="focus-ring mt-2 block w-full rounded-xl border border-line px-3 py-3 text-sm" />{form.formState.errors.name && <span className="mt-1 block text-xs text-red-700">{form.formState.errors.name.message}</span>}</label><label className="block text-sm font-medium">Email<input autoComplete="email" type="email" {...form.register("email")} className="focus-ring mt-2 block w-full rounded-xl border border-line px-3 py-3 text-sm" />{form.formState.errors.email && <span className="mt-1 block text-xs text-red-700">{form.formState.errors.email.message}</span>}</label><label className="block text-sm font-medium">Phone for reminders <span className="font-normal text-muted">(optional, E.164 format)</span><input autoComplete="tel" type="tel" placeholder="+14155552671" {...form.register("phoneE164")} className="focus-ring mt-2 block w-full rounded-xl border border-line px-3 py-3 text-sm" />{form.formState.errors.phoneE164 && <span className="mt-1 block text-xs text-red-700">{form.formState.errors.phoneE164.message}</span>}</label>{notice && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{notice}</p>}<button disabled={submitting || !selected} className="focus-ring w-full rounded-xl bg-brand-strong px-4 py-3 text-sm font-semibold text-white transition-opacity hover:bg-brand disabled:cursor-not-allowed disabled:opacity-50">{submitting ? "Reserving…" : "Continue to deposit checkout"}</button></form>
  </div>;
}
