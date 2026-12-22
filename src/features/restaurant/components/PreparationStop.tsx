import { useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Button, Checkbox, HelperText, RadioButton, Text, TextInput } from "react-native-paper";
import { fieldIssue } from "../logic/fieldValidation";
import { previewPreparationStop, stopPreparation } from "../api/restaurantApi";
import { RestaurantApiError, restaurantErrorMessage } from "../api/restaurantClient";
import { useRestaurant } from "../context/RestaurantContext";
import { emptyStop, newStop, stopForm, stopPayload, type StopCommand, type StopForm, type StopQuote } from "../logic/preparationStop";
import { stopJournal } from "../state/stopJournal";
import { spacing } from "@/theme/tokens";

/** Mounted for one site, user, profile and ticket. Never replay a stop automatically. */
export function PreparationStop({ ticket, user, allowed, onChanged }: {
  ticket: string; user: string; allowed: boolean; onChanged: () => void;
}) {
  const { connection, posProfile } = useRestaurant();
  const journal = useMemo(() => stopJournal(connection.companyUrl, user, posProfile, ticket), [connection.companyUrl, user, posProfile, ticket]);
  const [initial] = useState(() => {
    try { return { saved: journal.read(), error: "" }; }
    catch (e) { return { saved: null, error: restaurantErrorMessage(e, "Cannot access stop recovery.") }; }
  });
  const [pending, setPending] = useState<StopCommand | null>(initial.saved?.command ?? null);
  const [quote, setQuote] = useState<StopQuote | null>(initial.saved?.quote ?? null);
  const [form, setForm] = useState<StopForm>(() => pending ? stopForm(pending) : emptyStop);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initial.error);
  const [done, setDone] = useState(false);
  const running = useRef(false);
  const [attempted, setAttempted] = useState(false);
  const inputs = useRef<Record<string, { focus: () => void } | null>>({});
  const issue = !pending && quote ? fieldIssue(() => stopPayload(quote, form)) : null;
  const feedback = (key: string) => attempted && issue?.field === key ? issue.message : undefined;

  async function review() {
    setOpen(true);
    if (pending || initial.error || running.current) return;
    setAttempted(false);
    running.current = true; setBusy(true); setError(""); setQuote(null); setForm(emptyStop); setDone(false);
    try { setQuote(await previewPreparationStop(connection, ticket)); }
    catch (e) { setError(restaurantErrorMessage(e, "Could not review preparation.")); }
    finally { running.current = false; setBusy(false); }
  }
  async function confirm() {
    if (running.current || !quote || initial.error) return;
    setAttempted(true);
    if (!pending && issue) { inputs.current[issue.field]?.focus(); return; }
    running.current = true; setBusy(true); setError("");
    let submitted = false;
    try {
      const command = journal.read()?.command ?? newStop(quote, form);
      journal.save(quote, command); setPending(command); submitted = true;
      await stopPreparation(connection, command);
      journal.clear(); setPending(null); setOpen(false); setDone(true);
    } catch (e) {
      if (submitted && e instanceof RestaurantApiError && !e.isConnection && !e.cause && e.code &&
          !["PermissionError", "IDEMPOTENCY_CONFLICT"].includes(e.code)) {
        try { journal.clear(); setPending(null); setQuote(null); } catch { /* Keep the original request. */ }
      }
      setError(restaurantErrorMessage(e, "The result is unconfirmed. Retry the original stop."));
    } finally { running.current = false; setBusy(false); if (submitted) onChanged(); }
  }
  if (!allowed && !pending && !initial.error && !done && !open) return null;
  if (!open) return <View>
    {done && <Text accessibilityRole="alert">Preparation stopped. The order has been updated.</Text>}
    {(allowed || pending || initial.error) ? <Button onPress={() => void review()}>{pending ? "Review preparation stop" : "Stop preparation"}</Button> : null}
  </View>;
  const locked = busy || !!pending;
  const materials = quote?.lines.filter(l => form.lines.includes(l.line_id)).flatMap(l => l.materials) ?? [];
  return <View style={{ gap: spacing.xs }}>
    <Text variant="titleMedium">Stop unfinished preparation</Text>
    <Text>{pending ? "This stop is unconfirmed. Retry the same request to check its result." :
      "Stops all unfinished portions of each selected dish. Ready and served portions stay on the bill."}</Text>
    {quote?.lines.map(line => <View key={line.line_id}>
      <Checkbox.Item accessibilityLabel={`Stop unfinished ${line.item_name}`} label={`${line.item_name}: stop ${line.qty} ${line.uom}, keep ${line.ready_qty} ready/served`}
        disabled={locked} status={form.lines.includes(line.line_id) ? "checked" : "unchecked"}
        onPress={() => setForm(f => ({ ...f, lines: f.lines.includes(line.line_id) ? f.lines.filter(id => id !== line.line_id) : [...f.lines, line.line_id] }))} />
      {!!line.recorded_consumption?.length && <Text>Already issued: {line.recorded_consumption.map(p => `${p.qty} ${p.uom} ${p.item_code}`).join(", ")}</Text>}
    </View>)}
    {quote && !quote.lines.length && <Text>No unfinished cooking is eligible to stop.</Text>}
    {!!feedback("selection") && <HelperText type="error">{feedback("selection")}</HelperText>}
    {!!materials.length && <Text>Enter additional ingredients used or spoiled. Enter 0 for unused stock. Do not include quantities already issued.</Text>}
    {materials.map(part => <View key={part.id}><TextInput mode="outlined" keyboardType="decimal-pad" disabled={locked}
      ref={(input: { focus: () => void } | null) => { inputs.current[part.id] = input; }}
      error={!!feedback(part.id)} accessibilityHint={feedback(part.id)}
      label={`${part.item_name} · ${part.warehouse} · up to ${part.max_qty} ${part.uom}`}
      value={form.usage[part.id] ?? ""} onChangeText={v => setForm(f => ({ ...f, usage: { ...f.usage, [part.id]: v } }))} />
      {!!feedback(part.id) && <HelperText type="error">{feedback(part.id)}</HelperText>}</View>)}
    {!!form.lines.length && <>
      <Text variant="titleSmall">Charge for the stopped portions</Text>
      {(["Remove charge", "Keep charge"] as const).map(charge => <RadioButton.Item key={charge} accessibilityLabel={charge} label={charge} value={charge}
        disabled={locked} status={form.charge === charge ? "checked" : "unchecked"} onPress={() => setForm(f => ({ ...f, charge }))} />)}
      {!!feedback("decision") && <HelperText type="error">{feedback("decision")}</HelperText>}
      {form.charge === "Keep charge" && <Text>{quote?.charge_item ? `Bill as ${quote.charge_item}.` : "Configure a Cancellation Charge Item first."}</Text>}
      <TextInput mode="outlined" label="Reason for stopping" accessibilityLabel="Reason for stopping" disabled={locked} maxLength={500} value={form.reason}
        ref={(input: { focus: () => void } | null) => { inputs.current.reason = input; }}
        error={!!feedback("reason")} accessibilityHint={feedback("reason")}
        onChangeText={reason => setForm(f => ({ ...f, reason }))} />
      {!!feedback("reason") && <HelperText type="error">{feedback("reason")}</HelperText>}
    </>}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {!quote && !initial.error ? <Button loading={busy} disabled={busy} onPress={() => void review()}>Review latest preparation</Button> : null}
    {!!quote && <Button mode="contained" loading={busy} disabled={busy || !quote.lines.length} onPress={() => void confirm()}>
      {pending ? "Retry original stop" : "Confirm stop"}
    </Button>}
    <Button disabled={busy} onPress={() => setOpen(false)}>Back</Button>
  </View>;
}
