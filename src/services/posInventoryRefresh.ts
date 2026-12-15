import { PosCartItem } from "@/features/pos/types";
import { postVunaMethod } from "@/services/frappeClient";
import {
  patchCachedCatalogueItems,
  markWorkspaceForStockRecovery,
} from "@/services/posCacheInvalidation";

/**
 * Refreshes only stock rows affected by a committed sale. Pricing is omitted
 * deliberately: customer/price-list rates are cart-contextual and must not
 * overwrite the profile-default catalogue snapshot.
 */
export async function refreshSoldItemStock({
  companyUrl,
  items,
  posProfile,
  sessionId,
}: {
  companyUrl: string;
  items: Pick<PosCartItem, "item_code" | "bundle_items">[];
  posProfile: string;
  sessionId: string;
}) {
  const itemCodes = [...new Set(items.flatMap(item =>
    [item.item_code, ...(item.bundle_items ?? []).map(part => part.item_code)]))];
  try {
    if (!itemCodes.length) throw new Error("Unknown stock scope");
    const patches = [];
    for (let i = 0; i < itemCodes.length; i += 200) {
      const codes = itemCodes.slice(i, i + 200);
      const balances = await postVunaMethod<Record<string, number | null>>(
        companyUrl, sessionId, "vunapos.api.item.get_stock_balances",
        { item_codes: JSON.stringify(codes), pos_profile: posProfile },
      );
      for (const code of codes) {
        if (!Object.prototype.hasOwnProperty.call(balances, code) ||
            (balances[code] !== null && !Number.isFinite(balances[code]))) {
          throw new Error("Incomplete stock response");
        }
        patches.push({ item_code: code, actual_qty: balances[code] });
      }
    }
    await patchCachedCatalogueItems({ companyUrl, posProfile, sessionId, patches });
  } catch {
    await markWorkspaceForStockRecovery(companyUrl, sessionId);
  }
}
