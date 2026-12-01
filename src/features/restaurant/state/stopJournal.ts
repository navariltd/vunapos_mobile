import storage from "expo-sqlite/kv-store";
import { stopForm, stopPayload, type StopCommand, type StopQuote } from "../logic/preparationStop";

export function stopJournal(site: string, user: string, profile: string, ticket: string) {
  const key = JSON.stringify(["preparation-stop-v1", site, user, profile, ticket]);
  return {
    read() {
      const raw = storage.getItemSync(key);
      if (raw == null) return null;
      try {
        const { command, quote }: { command: StopCommand; quote: StopQuote } = JSON.parse(raw);
        if (!command.request_key || quote.ticket !== ticket || command.ticket !== ticket || !quote.fingerprint ||
          quote.fingerprint !== command.fingerprint) throw new Error();
        const checked = stopPayload(quote, stopForm(command));
        if (Object.keys(command.used).length !== Object.keys(checked.used).length ||
          Object.entries(checked.used).some(([id,n]) => command.used[id] !== n)) throw new Error();
        return { command, quote };
      } catch { throw new Error("The saved stop request cannot be read. Check the ticket with a manager before making another change."); }
    },
    save: (quote: StopQuote, command: StopCommand) => storage.setItemSync(key, JSON.stringify({ quote, command })),
    clear: () => storage.removeItemSync(key),
  };
}
