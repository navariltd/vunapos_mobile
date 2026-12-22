import type { KitchenTicketDTO } from "../types";
import { newId } from "./ids";
import { ActionFieldError } from "./fieldValidation";

export const exceptionTypes = {
  remake: { flag: "can_remake", label: "Request remake", review: "preview_remake", method: "request_remake",
    note: "Prepare a replacement without charging again. Choose what happens to the original food." },
  cancel: { flag: "can_cancel_remake", label: "Cancel replacement", review: null, method: "cancel_remake",
    note: "Cancel this replacement ticket, not the original order." },
  reject: { flag: "can_reject", label: "Record rejected food", review: "preview_rejection", method: "reject_prepared_items",
    note: "Record food the guest rejected. Choose whether it stays on the bill. No replacement is made." },
  waste: { flag: "can_record_waste", label: "Record food waste", review: "preview_restaurant_waste", method: "record_restaurant_waste",
    note: "Move the posted cost of billed food to waste expense. This does not refund the guest or deduct stock again." },
} as const;
export type Incident = keyof typeof exceptionTypes;
export type FoodQuote = {
  ticket: string; fingerprint: string; lines: { line_id: string; item_name: string; uom: string; max_qty: number; unit_cost?: number }[];
  invoice?: string; currency?: string; waste_account?: string;
};
export type FoodReview = { kind: Incident; quote: FoodQuote; status: KitchenTicketDTO["status"]; modified?: string };
export type FoodForm = { amounts: Record<string,string>; decision: string; reason: string };
export const blankFoodForm: FoodForm = { amounts: {}, decision: "", reason: "" };
export function choices(kind: Incident) {
  return kind === "remake" ? ["Discard", "Keep for guest"] : kind === "reject" ? ["Keep charge", "Remove charge"] : [];
}
export function foodCommand(review: FoodReview, form: FoodForm, request_key: string) {
  const { kind, quote } = review;
  if (!form.reason.trim() || form.reason.trim().length > 500) throw new ActionFieldError("reason", "Enter a reason of up to 500 characters.");
  const common = { ticket: quote.ticket, reason: form.reason.trim(), request_key };
  if (kind === "cancel") {
    if (!review.modified) throw new Error("Refresh the ticket before cancelling its replacement.");
    return { ...common, expected_status: review.status, expected_modified: review.modified };
  }
  if (!quote.fingerprint) throw new Error("Refresh the quantities before confirming.");
  const quantities: Record<string,number> = {};
  for (const [id, raw] of Object.entries(form.amounts)) {
    if (!raw.trim()) continue;
    const row = quote.lines.find(l => l.line_id === id);
    const n = Number(raw);
    if (!row || !/^\d*\.?\d+$/.test(raw.trim()) || !Number.isFinite(n) || n > row.max_qty)
      throw new ActionFieldError(id, `Check the quantity for ${row?.item_name ?? "this item"}.`);
    if (n > 0) quantities[id] = n;
  }
  if (!Object.keys(quantities).length) throw new ActionFieldError("selection", "Enter at least one eligible portion.");
  if (choices(kind).length && !choices(kind).includes(form.decision)) throw new ActionFieldError("decision", "Choose an outcome before confirming.");
  return { ...common, quantities, fingerprint: quote.fingerprint,
    ...(kind === "remake" ? { disposition: form.decision } : kind === "reject" ? { charge: form.decision } : {}) };
}
export const newFoodRequest = (review: FoodReview, form: FoodForm) => ({ review, form, key: newId() });
export type FoodRequest = ReturnType<typeof newFoodRequest>;
