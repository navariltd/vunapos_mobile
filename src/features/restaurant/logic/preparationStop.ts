import { newId } from "./ids";
import { ActionFieldError } from "./fieldValidation";

export type StopCharge = "Keep charge" | "Remove charge";
export type StopQuote = {
  ticket: string; fingerprint: string; charge_item?: string | null; waste_account?: string | null;
  lines: { line_id: string; item_name: string; qty: number; ready_qty: number; uom: string;
    recorded_consumption?: { item_code: string; qty: number; uom: string }[];
    materials: { id: string; item_name: string; warehouse: string; uom: string; max_qty: number; kind: string }[];
  }[];
};
export type StopForm = { lines: string[]; usage: Record<string, string>; reason: string; charge: StopCharge | "" };
export const emptyStop: StopForm = { lines: [], usage: {}, reason: "", charge: "" };
export function stopPayload(quote: StopQuote, form: StopForm) {
  const lines = quote.lines.filter(row => form.lines.includes(row.line_id));
  if (!lines.length || lines.length !== form.lines.length) throw new ActionFieldError("selection", "Select the dishes to stop.");
  const used: Record<string, number> = {};
  for (const part of lines.flatMap(line => line.materials)) {
    const value = form.usage[part.id]?.trim();
    const qty = Number(value);
    if (!value || !/^\d*\.?\d+$/.test(value) || !Number.isFinite(qty) || qty > part.max_qty)
      throw new ActionFieldError(part.id, `Enter 0 to ${part.max_qty} ${part.uom} used for ${part.item_name}.`);
    if (qty && !quote.waste_account) throw new Error("Set the Waste Expense Account on the POS Profile to record used ingredients.");
    used[part.id] = qty;
  }
  if (form.charge !== "Remove charge" && form.charge !== "Keep charge") throw new ActionFieldError("decision", "Choose what happens to the charge.");
  if (form.charge === "Keep charge" && !quote.charge_item) throw new Error("Set a Cancellation Charge Item on the POS Profile to keep the charge.");
  if (!form.reason.trim() || form.reason.trim().length > 500) throw new ActionFieldError("reason", "Enter a reason of up to 500 characters.");
  return { ticket: quote.ticket, fingerprint: quote.fingerprint, line_ids: lines.map(l => l.line_id), used, reason: form.reason.trim(), charge: form.charge };
}
export const newStop = (quote: StopQuote, form: StopForm) => ({
  ...stopPayload(quote, form), request_key: newId(),
});
export type StopCommand = ReturnType<typeof newStop>;
export const stopForm = (command: StopCommand): StopForm => ({
  lines: command.line_ids, reason: command.reason, charge: command.charge,
  usage: Object.fromEntries(Object.entries(command.used).map(([id,n]) => [id, String(n)])),
});
