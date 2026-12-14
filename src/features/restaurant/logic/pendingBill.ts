import type { InvoiceDTO } from "../types";

// Only a submitted invoice is a receipt. Older servers omit queue_status for workflow drafts.
export function pendingBill({ docstatus, queue_status }: Pick<InvoiceDTO, "docstatus" | "queue_status">) {
  if (docstatus === 2 || queue_status === "Cancelled")
    return { title: "Bill cancelled", message: "Ask accounts to review recorded payments before collecting again.", workflow: false };
  if (docstatus === 1) return null;
  switch (queue_status) {
    case "Queued":
    case "Processing":
      return { title: queue_status === "Queued" ? "Bill queued" : "Submitting bill", message: "The table stays assigned until the invoice posts. Do not collect payment again.", workflow: false };
    case "Failed":
    case "Requires Review":
      return { title: queue_status === "Failed" ? "Submission failed" : "Bill needs review", message: "Open Sales history → Checkout queue to review this invoice. Do not collect payment again.", workflow: false };
    default:
      return { title: "Awaiting approval", message: "Saved for workflow approval. The table stays assigned until submission. Do not collect payment again.", workflow: true };
  }
}
