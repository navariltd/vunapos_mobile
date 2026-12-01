import storage from "expo-sqlite/kv-store";
import { exceptionTypes, foodCommand, type FoodRequest } from "../logic/foodException";

export function foodJournal(site: string, user: string, profile: string, ticket: string) {
  const key = JSON.stringify(["food-exception-v1", site, user, profile, ticket]);
  return {
    read(): FoodRequest | null {
      const raw = storage.getItemSync(key);
      if (raw == null) return null;
      try {
        const saved: FoodRequest = JSON.parse(raw);
        if (!saved.key || !Object.hasOwn(exceptionTypes, saved.review.kind) || saved.review.quote.ticket !== ticket) throw new Error();
        foodCommand(saved.review, saved.form, saved.key);
        return saved;
      } catch { throw new Error("Cannot read the saved request. Check the ticket history before changing it again."); }
    },
    save: (request: FoodRequest) => storage.setItemSync(key, JSON.stringify(request)),
    clear: () => storage.removeItemSync(key),
  };
}
