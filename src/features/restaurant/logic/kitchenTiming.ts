import type { KitchenStage, KitchenTicketDTO } from "@/features/restaurant/types";

export const stages: Record<KitchenStage, [string, string]> = {
  acceptance: ["Sent → Accepted", "Awaiting acceptance"],
  queue: ["Accepted → Preparing", "Awaiting preparation"],
  preparation: ["Preparing → Ready", "Preparing"],
  service: ["Ready → Served", "Awaiting service"],
};

export function elapsed(start?: string | null, end?: string | null) {
  if (!start || !end) return null;
  const seconds = (Date.parse(end) - Date.parse(start)) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : null;
}

export function duration(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "Time not recorded";
  const s = Math.max(0, Math.floor(seconds));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`;
}

export function cardTiming(ticket: KitchenTicketDTO, now: Date) {
  const t = ticket.timing;
  const closed = ["Cancelled", "Completed", "Served"].includes(ticket.status);
  const seconds = closed ? elapsed(t?.sent_at, t?.finished_at) : elapsed(t?.current?.since, now.toISOString());
  const label = closed ? "Total" : t?.current && stages[t.current.stage]?.[1];
  return { text: label ? `${label} · ${duration(seconds)}` : null, late: !closed && seconds !== null && seconds >= 1200 };
}
