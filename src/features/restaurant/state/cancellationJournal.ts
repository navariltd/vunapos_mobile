import storage from "expo-sqlite/kv-store";
import { selection, type PendingCancellation } from "../logic/placedCancellation";

export function cancellationJournal(site: string, user: string, profile: string, order: string) {
  const key = JSON.stringify(["placed-cancellation-v1", site, user, profile, order]);
  return {
    exists: () => storage.getItemSync(key) !== null,
    read(): PendingCancellation | null {
      const raw = storage.getItemSync(key);
      if (raw === null) return null;
      const { quote, command } = JSON.parse(raw) as PendingCancellation;
      if (quote?.order !== order || command?.order !== order || !command.request_key || !quote.fingerprint ||
        quote.fingerprint !== command.fingerprint || !quote.pos_profile || typeof quote.requires_manager_pin !== "boolean" ||
        !Array.isArray(quote.lines) || !command.reason?.trim() || !selection(quote,
          Object.fromEntries(Object.entries(command.quantities).map(([id, n]) => [id, String(n)])))) {
        throw new Error("Cannot read the pending cancellation. Ask a manager to check the order before retrying.");
      }
      return { quote, command };
    },
    save: (pending: PendingCancellation) => storage.setItemSync(key, JSON.stringify(pending)),
    clear: () => storage.removeItemSync(key),
  };
}
