import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Button, Text, TextInput } from "react-native-paper";
import { cancelOrderItems, previewItemCancellation } from "../api/restaurantApi";
import { RestaurantApiError, restaurantErrorMessage } from "../api/restaurantClient";
import { useRestaurant } from "../context/RestaurantContext";
import { prepareCancellation, selection, type CancellationQuote, type PendingCancellation } from "../logic/placedCancellation";
import { cancellationJournal } from "../state/cancellationJournal";
import { ManagerPinSheet } from "./ManagerPinSheet";
import { Sheet } from "./Sheet";

export function PlacedCancellationSheet({ order, onClose, onApplied }: {
  order: string; onClose: () => void; onApplied: () => void;
}) {
  const { connection, shift, posProfile } = useRestaurant();
  const user = shift?.cashier;
  const journal = useMemo(() => user && cancellationJournal(connection.companyUrl, user, posProfile, order),
    [connection.companyUrl, user, posProfile, order]);
  const [quote, setQuote] = useState<CancellationQuote | null>(null);
  const [pending, setPending] = useState<PendingCancellation | null>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pin, setPin] = useState(false);
  const [busy, setBusy] = useState(true);
  const running = useRef(false);

  const review = useCallback(async (signal?: AbortSignal) => {
    try {
      if (!journal) throw new Error("Open your POS shift before cancelling items.");
      const saved = journal.read();
      const latest = saved?.quote ?? await previewItemCancellation(connection, order);
      if (signal?.aborted) return;
      setPending(saved); setQuote(latest);
      if (saved) {
        setInputs(Object.fromEntries(Object.entries(saved.command.quantities).map(([k,v]) => [k, String(v)])));
        setReason(saved.command.reason);
      }
    } catch (e) {
      if (!signal?.aborted) setError(restaurantErrorMessage(e, "Could not review this order."));
    } finally { if (!signal?.aborted) setBusy(false); }
  }, [connection, journal, order]);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return review(controller.signal); });
    return () => controller.abort();
  }, [review]);

  async function submit(token?: string) {
    if (!journal || !quote || running.current) return;
    running.current = true; setBusy(true); setPin(false); setError("");
    let sent = false;
    try {
      const request = journal.read() ?? prepareCancellation(quote, inputs, reason);
      journal.save(request); setPending(request);
      sent = true;
      await cancelOrderItems(connection, request.command, token);
      journal.clear();
      onApplied();
    } catch (e) {
      if (sent && e instanceof RestaurantApiError && !e.isConnection && !e.cause && e.code && e.code !== "IDEMPOTENCY_CONFLICT") {
        try { journal.clear(); setPending(null); setQuote(null); } catch { /* Preserve original for retry. */ }
      }
      setError(restaurantErrorMessage(e, "Cancellation not confirmed."));
    } finally { running.current = false; setBusy(false); }
  }
  const valid = quote && (pending || (selection(quote, inputs) && reason.trim()));
  return <Sheet visible title="Cancel placed items" description={order} onClose={() => { if (!running.current) onClose(); }}
    footer={!pin && <Button mode="contained" loading={busy} disabled={!valid || busy}
      onPress={() => quote?.requires_manager_pin ? setPin(true) : void submit()}>
      {pending ? "Retry original cancellation" : "Confirm cancellation"}
    </Button>}>
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {pin && quote ? <ManagerPinSheet inline action="order_cancel" approvalProfile={quote.pos_profile}
      description="Approve the selected quantities for this order." onClose={() => setPin(false)} onApproved={submit} /> : <>
      {busy && !quote ? <ActivityIndicator /> : null}
      {!quote && !busy ? <Button onPress={() => {
        setError(""); setBusy(true); setInputs({}); setReason(""); void review();
      }}>Review latest quantities</Button> : null}
      {quote && <>
        <Text>{pending ? "The last cancellation is unconfirmed. Retry those same quantities to check its result." :
          "Enter only the quantities to cancel. Linked add-ons follow their dish."}</Text>
        {quote.lines.map(line => <TextInput key={line.line_id} mode="outlined" keyboardType="decimal-pad"
          label={line.item_name} accessibilityLabel={`Cancel quantity for ${line.item_name}, up to ${line.max_cancel_qty} ${line.uom}`}
          placeholder={line.max_cancel_qty ? `Up to ${line.max_cancel_qty} ${line.uom}` : "None available to cancel"}
          disabled={busy || !!pending || !line.max_cancel_qty} value={inputs[line.line_id] ?? ""}
          onChangeText={text => setInputs(current => ({ ...current, [line.line_id]: text }))} />)}
        <TextInput label="Reason for cancellation" accessibilityLabel="Reason for cancellation" mode="outlined" maxLength={500} disabled={busy || !!pending}
          value={reason} onChangeText={setReason} />
        {Object.values(inputs).some(v => v.trim() && Number(v) !== 0) && !selection(quote, inputs) ?
          <Text accessibilityRole="alert">Enter a positive quantity within the limit shown for each item.</Text> : null}
      </>}
    </>}
  </Sheet>;
}
