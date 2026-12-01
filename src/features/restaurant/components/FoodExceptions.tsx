import { useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { ActivityIndicator, Button, RadioButton, Text, TextInput } from "react-native-paper";
import { reviewFood, applyFoodException } from "../api/restaurantApi";
import { RestaurantApiError, restaurantErrorMessage } from "../api/restaurantClient";
import { useRestaurant } from "../context/RestaurantContext";
import { blankFoodForm, choices, exceptionTypes, foodCommand, newFoodRequest, type FoodReview, type Incident } from "../logic/foodException";
import { foodJournal } from "../state/foodJournal";
import type { KitchenTicketDTO } from "../types";
import { spacing } from "@/theme/tokens";

export function FoodExceptions({ ticket, user, changed }: { ticket: KitchenTicketDTO; user: string; changed: () => void }) {
  const { connection, posProfile } = useRestaurant();
  const journal = useMemo(() => foodJournal(connection.companyUrl, user, posProfile, ticket.name), [connection.companyUrl, user, posProfile, ticket.name]);
  const [initial] = useState(() => {
    try { return { pending: journal.read(), error: "" }; }
    catch (e) { return { pending: null, error: restaurantErrorMessage(e, "Cannot access recovery.") }; }
  });
  const [pending, setPending] = useState(initial.pending);
  const [review, setReview] = useState<FoodReview | null>(initial.pending?.review ?? null);
  const [form, setForm] = useState(initial.pending?.form ?? blankFoodForm);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(initial.error);
  const running = useRef(false);
  const available = (Object.keys(exceptionTypes) as Incident[]).filter(kind => ticket[exceptionTypes[kind].flag]);

  async function select(kind: Incident) {
    if (running.current || pending || initial.error) return;
    running.current = true; setBusy(true); setMessage(""); setForm(blankFoodForm);
    try {
      const method = exceptionTypes[kind].review;
      const quote = method ? await reviewFood(connection, method, ticket.name) : { ticket: ticket.name, fingerprint: "", lines: [] };
      if (quote.ticket !== ticket.name) throw new Error("Refresh this ticket and review it again.");
      setReview({ kind, quote, status: ticket.status, modified: ticket.modified });
    } catch (e) { setMessage(restaurantErrorMessage(e, "Could not review the ticket.")); }
    finally { running.current = false; setBusy(false); }
  }
  async function submit() {
    if (!review || running.current || initial.error) return;
    running.current = true; setBusy(true); setMessage("");
    let sent = false;
    try {
      const request = journal.read() ?? newFoodRequest(review, form);
      const command = foodCommand(request.review, request.form, request.key);
      journal.save(request); setPending(request); sent = true;
      await applyFoodException(connection, exceptionTypes[request.review.kind].method, command);
      journal.clear(); setPending(null); setReview(null); setOpen(false);
      setMessage(({ remake: "Replacement requested.", cancel: "Replacement cancelled.", reject: "Rejection recorded.", waste: "Waste recorded." })[request.review.kind]);
    } catch (e) {
      if (sent && e instanceof RestaurantApiError && !e.cause && !e.isConnection && e.code && !["IDEMPOTENCY_CONFLICT", "PermissionError"].includes(e.code)) {
        try { journal.clear(); setPending(null); setReview(null); } catch { /* Preserve recovery. */ }
      }
      setMessage(restaurantErrorMessage(e, "Result unconfirmed. Retry the original request."));
    } finally { running.current = false; setBusy(false); if (sent) changed(); }
  }
  if (!available.length && !pending && !message && !open) return null;
  const locked = !!pending || busy;
  return <View style={{ gap: spacing.xs }}>
    {!!message && <Text accessibilityRole="alert">{message}</Text>}
    {!open ? (pending || available.length > 0) && <Button disabled={!!initial.error} onPress={() => setOpen(true)}>
      {pending ? "Review unconfirmed request" : "Food exceptions"}
    </Button> : <>
      {busy && <ActivityIndicator />}
      {!review ? <ActionList available={available} busy={busy} select={select} /> : <>
        <Text variant="titleMedium">{exceptionTypes[review.kind].label}</Text>
        <Text>{exceptionTypes[review.kind].note}</Text>
        {!!review.quote.invoice && <Text>Bill: {review.quote.invoice} · Waste account: {review.quote.waste_account}</Text>}
        {review.kind !== "cancel" && !review.quote.lines.some(l => l.max_qty > 0) && <Text>No eligible portions remain.</Text>}
        {review.quote.lines.filter(line => line.max_qty > 0).map(line => <View key={line.line_id}>
          <Text>{line.item_name} · Up to {line.max_qty} {line.uom}{line.unit_cost == null ? "" : ` · Unit cost: ${review.quote.currency ?? ""} ${line.unit_cost}`}</Text>
          <TextInput mode="outlined" label="Portions" accessibilityLabel={`Portions of ${line.item_name}`} keyboardType="decimal-pad"
            disabled={locked} value={form.amounts[line.line_id] ?? ""} onChangeText={v => setForm(f => ({ ...f, amounts: { ...f.amounts, [line.line_id]: v } }))} />
        </View>)}
        {choices(review.kind).map(v => <RadioButton.Item key={v} value={v} label={v} accessibilityLabel={v} disabled={locked}
          status={v === form.decision ? "checked" : "unchecked"} onPress={() => setForm(f => ({ ...f, decision: v }))} />)}
        <TextInput label="Reason" accessibilityLabel="Exception reason" mode="outlined" maxLength={500} disabled={locked}
          value={form.reason} onChangeText={reason => setForm(f => ({ ...f, reason }))} />
        <Button disabled={busy || (!pending && review.kind !== "cancel" && !review.quote.lines.some(l => l.max_qty > 0))}
          mode="contained" onPress={() => void submit()}>{pending ? "Retry original request" : `Confirm: ${exceptionTypes[review.kind].label}`}</Button>
      </>}
      <Button disabled={busy} onPress={() => { setOpen(false); if (!pending) setReview(null); }}>Back</Button>
    </>}
  </View>;
}

function ActionList({ available, busy, select }: { available: Incident[]; busy: boolean; select: (k: Incident) => Promise<void> }) {
  return <>{available.map(k => <Button key={k} disabled={busy} onPress={() => void select(k)}>{exceptionTypes[k].label}</Button>)}</>;
}
