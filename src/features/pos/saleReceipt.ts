import { getVunaMethod } from "@/services/frappeClient";
import { printReceipt } from "@/features/printing/receiptPrinter";

export type ReceiptRequest = { invoiceDoctype: string; invoiceName: string; printFormat?: string | null };
function params(request: ReceiptRequest) {
  return {
    invoice_doctype: request.invoiceDoctype, invoice_name: request.invoiceName,
    ...(request.printFormat?.trim() ? { print_format: request.printFormat.trim() } : {}),
  };
}
export async function renderReceipt(site: string, session: string, request: ReceiptRequest) {
  const receipt = await getVunaMethod<{ html: string }>(site, session, "vunapos.api.print.render_invoice", params(request));
  if (!receipt.html?.trim()) throw new Error("The server did not return a receipt for this invoice.");
  return receipt.html;
}
export function printSaleReceipt(site: string, session: string, request: ReceiptRequest,
  options: { automatic?: boolean; active?: () => boolean } = {}) {
  return printReceipt({
    html: () => renderReceipt(site, session, request),
    pdf: async () => {
      const result = await getVunaMethod<{ pdf: string }>(site, session,
        "vunapos.api.print.render_thermal_receipt", params(request));
      return result.pdf ?? "";
    },
  }, options);
}
