import { newId } from "./ids";

export type CancellationQuote = {
  order: string; fingerprint: string; pos_profile: string; requires_manager_pin: boolean;
  lines: { line_id: string; item_name: string; qty: number; uom: string; max_cancel_qty: number }[];
};
export type CancellationCommand = {
  order: string; fingerprint: string; quantities: Record<string, number>; reason: string; request_key: string;
};
export type PendingCancellation = { quote: CancellationQuote; command: CancellationCommand };

export function selection(quote: CancellationQuote, inputs: Record<string, string>) {
  const result: Record<string, number> = {};
  for (const [id, text] of Object.entries(inputs)) {
    if (!text.trim()) continue;
    const n = Number(text);
    const row = quote.lines.find(line => line.line_id === id);
    if (!row || !/^\d*\.?\d+$/.test(text.trim()) || !Number.isFinite(n) || n > row.max_cancel_qty) return null;
    if (n > 0) result[id] = n;
  }
  return Object.keys(result).length ? result : null;
}

export function prepareCancellation(quote: CancellationQuote, inputs: Record<string, string>, reason: string): PendingCancellation {
  const quantities = selection(quote, inputs);
  if (!quantities || !reason.trim() || reason.trim().length > 500) throw new Error("Check the quantities and enter a cancellation reason.");
  return { quote, command: { order: quote.order, fingerprint: quote.fingerprint, reason: reason.trim(), quantities, request_key: newId() } };
}
