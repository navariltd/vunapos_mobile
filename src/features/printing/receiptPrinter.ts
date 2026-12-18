import { requireOptionalNativeModule } from "expo-modules-core";
import * as Print from "expo-print";

export type PrinterCapability = { adapter: string; width: number; status: number };
type BuiltInPrinter = {
  capabilities(): Promise<PrinterCapability | null>;
  printPdf(base64: string): Promise<{ adapter: string; accepted: boolean }>;
};
export type ReceiptContent = {
  html: () => Promise<string>;
  pdf: () => Promise<string>;
};

let activeJob = false;

/** Only unsupported hardware can use the system dialog. A failed/uncertain
 * direct print must never silently retry through another transport. */
export async function printReceipt(
  content: ReceiptContent,
  options: { automatic?: boolean; active?: () => boolean } = {},
): Promise<"accepted" | "dialog" | "cancelled"> {
  if (activeJob) throw new Error("A receipt is already printing. Reprint this invoice from Sales once it finishes.");
  activeJob = true;
  const active = options.active ?? (() => true);
  try {
    if (!active()) return "cancelled";
    const native = requireOptionalNativeModule<BuiltInPrinter>("ReceiptPrinter");
    const capability = await native?.capabilities();
    if (!active()) return "cancelled";
    if (native && capability) {
      const pdf = await content.pdf();
      if (!pdf.trim()) throw new Error("The server returned an empty receipt PDF.");
      if (!active()) return "cancelled";
      const result = await native.printPdf(pdf);
      if (!result.accepted) throw new Error("Printing was not confirmed. Check the receipt before reprinting.");
      return "accepted";
    }
    if (options.automatic) {
      throw new Error("No supported built-in printer was found. Use Print receipt in Sales to open Android printing.");
    }
    const html = await content.html();
    if (!active()) return "cancelled";
    await Print.printAsync({ html });
    return "dialog";
  } finally { activeJob = false; }
}
