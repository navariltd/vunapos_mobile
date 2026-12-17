import type { OrderDraft } from "./orderDraft";

/** A contextual shortcut must never replace a protected or unfinished order. */
export function customerSaleBlocker(draft: OrderDraft | null): string | null {
  if (draft?.placement || draft?.opened_visit)
    return "Finish or recover the current order before starting a new sale.";
  if (draft && (draft.unsent.length || Object.keys(draft.edits).length || Object.keys(draft.headerEdits).length))
    return "Finish or clear the current cart before starting a new sale.";
  return null;
}
