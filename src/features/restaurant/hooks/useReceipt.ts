import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { useRef, useState } from "react";
import { printSaleReceipt } from "@/features/pos/saleReceipt";

import { renderReceipt, renderSessionBill } from "@/features/restaurant/api/restaurantApi";
import { restaurantErrorCode, restaurantErrorMessage } from "@/features/restaurant/api/restaurantClient";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";

/** Print or share an invoice using the POS Profile's print format. */
export function useReceipt() {
  const { connection, profile, posProfile } = useRestaurant();
  const active = useRef(false);
  const [working, setWorking] = useState<"print" | "share" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(document: { doctype: string; name: string } | { session: string; fingerprint: string }, action: "print" | "share", refresh?: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setWorking(action);
    setError(null);
    try {
      if (action === "print" && "doctype" in document) {
        await printSaleReceipt(connection.companyUrl, connection.sessionId, {
          invoiceDoctype: document.doctype, invoiceName: document.name, printFormat: profile.print_format,
        });
        return;
      }
      const { html } = "session" in document ? await renderSessionBill(connection, {
        ...document, pos_profile: posProfile,
      }) : await renderReceipt(connection, {
        invoice_doctype: document.doctype,
        invoice_name: document.name,
        print_format: profile.print_format,
      });
      if (!html?.trim()) throw new Error("The server returned an empty printout. Please try again.");
      if (action === "print") {
        await Print.printAsync({ html });
        return;
      }
      if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");
      const file = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(file.uri, { UTI: "com.adobe.pdf", mimeType: "application/pdf" });
    } catch (caught) {
      setError(restaurantErrorMessage(caught, "Could not prepare the receipt."));
      if (restaurantErrorCode(caught) === "SESSION_BILL_CHANGED") await refresh?.();
    } finally {
      active.current = false;
      setWorking(null);
    }
  }

  return {
    working,
    error,
    unpaidBill: (session: string, fingerprint: string, action: "print" | "share", refresh: () => Promise<void>) =>
      run({ session, fingerprint }, action, refresh),
    print: (invoice: { doctype: string; name: string }) => run(invoice, "print"),
    share: (invoice: { doctype: string; name: string }) => run(invoice, "share"),
  };
}
