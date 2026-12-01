import storage from "expo-sqlite/kv-store";
import type { OrderDraft } from "@/features/restaurant/logic/orderDraft";

/** Separate the counter's new sale from each visit's next round. */
export function restaurantDraftJournal(scope: string) {
  const key = (visit: string | null) => JSON.stringify(["restaurant-cart-v1", scope, visit]);
  return {
    read(visit: string | null): OrderDraft | null {
      const raw = storage.getItemSync(key(visit));
      if (!raw) return null;
      const draft = JSON.parse(raw) as OrderDraft;
      if (!draft?.idempotency_key || !Array.isArray(draft.unsent) || (draft.restaurant_session ?? null) !== visit)
        throw new Error("The saved restaurant cart could not be read.");
      return draft;
    },
    write(draft: OrderDraft) { storage.setItemSync(key(draft.restaurant_session ?? null), JSON.stringify(draft)); },
    remove(visit: string | null) { storage.removeItemSync(key(visit)); },
  };
}
