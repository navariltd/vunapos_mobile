import type { PosCartItem } from "./types";

let sequence = 0;
export function createCartLineId(itemCode: string) {
  return `${itemCode}::line::${Date.now().toString(36)}::${++sequence}`;
}

/** Legacy single-item drafts retain their existing key until duplicated. */
export function getCartLineId(item: PosCartItem) {
  return item.cart_line_id || item.item_code;
}
