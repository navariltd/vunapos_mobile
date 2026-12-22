import { useLayoutEffect, useRef } from "react";
import { useToast } from "@/components/feedback/ToastProvider";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import type { PosCheckoutResult } from "@/features/pos/types";
import { printSaleReceipt } from "@/features/pos/saleReceipt";
import { getVunaMethod } from "@/services/frappeClient";

/** Only the checkout owner prints, never a general invoice/realtime listener. */
export function useCheckoutReceipt(posProfile?: string, printFormat?: string | null) {
  const { companyUrl, sessionId } = useAppSession();
  const toast = useToast();
  const scopeRef = useRef<{ active: boolean; key: string; attempted: Set<string> } | null>(null);
  const key = JSON.stringify([companyUrl, sessionId, posProfile]);
  useLayoutEffect(() => {
    const scope = { active: true, key, attempted: new Set<string>() };
    scopeRef.current = scope;
    return () => { scope.active = false; };
  }, [key]);
  return async (result: PosCheckoutResult) => {
    const scope = scopeRef.current;
    if (!companyUrl || !sessionId || !posProfile || !scope?.active || scope.key !== key || result.workflowActionError) return;
    if (!["Sales Invoice", "POS Invoice"].includes(result.doctype)) return;
    if (result.docstatus !== 1 && !["Queued", "Processing"].includes(result.queue_status ?? "")) return;
    const invoiceKey = `${result.doctype}:${result.name}`;
    if (scope.attempted.has(invoiceKey)) return;
    scope.attempted.add(invoiceKey);
    try {
      let submitted = result.docstatus === 1;
      for (let attempt = 0; !submitted && attempt < 30; attempt++) {
        if (attempt) await new Promise(resolve => setTimeout(resolve, 2000));
        if (!scope.active) return;
        const status = await getVunaMethod<Pick<PosCheckoutResult, "docstatus" | "queue_status">>(
          companyUrl, sessionId, "vunapos.api.sales.get_receipt_status",
          { pos_profile: posProfile, invoice_doctype: result.doctype, invoice_name: result.name },
        );
        if (status.docstatus === 2 || ["Failed", "Requires Review", "Cancelled"].includes(status.queue_status ?? ""))
          throw new Error("Check the invoice in the Checkout Queue.");
        submitted = status.docstatus === 1;
      }
      if (!scope.active) return;
      if (!submitted) throw new Error("The invoice is still awaiting submission. Print it from Sales once submitted.");
      await printSaleReceipt(companyUrl, sessionId, {
        invoiceDoctype: result.doctype, invoiceName: result.name, printFormat,
      }, { automatic: true, active: () => scope.active });
    } catch (error) {
      if (scope.active) toast.warning(
        `${result.name}: ${error instanceof Error ? error.message : "Receipt printing was not confirmed."}`,
        { title: "Receipt printing", dedupeKey: `receipt:${invoiceKey}` },
      );
    }
  };
}
