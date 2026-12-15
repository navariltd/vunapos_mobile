import type { PosCartItem, PosCheckoutPreview } from "./types";

/** The exact inputs sent to preview_invoice, shared by cart and checkout. */
export function toCartPayload(items: PosCartItem[]) {
  return items.map((item) => ({
    batch_allocations: item.batch_allocations?.map((allocation) => ({
      batch_no: allocation.batch_no,
      qty: allocation.qty,
    })),
    item_code: item.item_code,
    item_note: item.item_note || undefined,
    pricing_override: item.pricing_override,
    qty: item.qty,
    conversion_factor:
      Number(item.conversion_factor || 1) !== 1
        ? item.conversion_factor
        : undefined,
    serial_allocations: item.serial_allocations,
    uom: item.uom || undefined,
  }));
}

export type ConfirmedCartPreview = {
  key: string;
  confirmedAt: number;
  response: PosCheckoutPreview;
};

export const CART_PREVIEW_REUSE_MS = 15_000;

export function previewKey(site: string, sid: string, profile: string, verification: string,
  customer: string | undefined, priceList: string | undefined, itemsPayload: string) {
  return JSON.stringify([site, sid, profile, verification, customer, priceList, itemsPayload]);
}
