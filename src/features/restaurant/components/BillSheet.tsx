import { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { ActivityIndicator, Button, HelperText, IconButton, Switch, Text, TextInput } from "react-native-paper";

import { checkoutSession, previewSessionBill, recordWalkout } from "@/features/restaurant/api/restaurantApi";
import { VisitGateway } from "./VisitGateway";
import { ReceiptPinPrompt } from "@/features/pos/components/ReceiptPinPrompt";
import { CheckoutSection } from "@/features/pos/components/CheckoutSection";
import { needsReceiptPin } from "@/features/pos/receiptPin";
import { VisitFields, VisitLoyalty, VisitWorkflow } from "./VisitBillOptions";
import { getPendingCheckoutUploads, useCheckoutUploads } from "@/features/pos/checkoutUploads";
import { visitReceipts } from "../logic/visitReceipts";
import { useRestaurantPin } from "@/features/restaurant/context/RestaurantPin";
import { restaurantErrorCode, restaurantErrorMessage } from "@/features/restaurant/api/restaurantClient";
import { CheckoutPaymentControl } from "@/features/pos/components/CheckoutPaymentControl";
import { CheckoutWorkflowFrame } from "@/features/pos/components/CheckoutWorkflowFrame";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { formatMoney } from "@/features/restaurant/format";
import { usePolledResource } from "@/features/restaurant/hooks/usePolledResource";
import { useReceipt } from "@/features/restaurant/hooks/useReceipt";
import {
  initialPaymentRows,
  creditPaymentError,
  manualPaymentModes,
  summarizePayments,
  todayIso,
  type PaymentRow,
} from "@/features/restaurant/logic/payments";
import type { RestaurantSessionDTO, SessionBillDTO, SessionSettlementDTO } from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

/**
 * The visit's bill across all its rounds (service charge and taxes included).
 * Everyone can review it; a cashier with payment rights checks out from here.
 * Previewing never creates an invoice or releases tables.
 */
export function BillSheet({
  session,
  onSettled,
  onClose,
}: {
  session: RestaurantSessionDTO;
  onSettled: (settlement: SessionSettlementDTO) => void;
  onClose: () => void;
}) {
  const { palette } = useAppearance();
  const restaurant = useRestaurant();
  const [points,setPoints] = useState(0);
  const [gatewayBusy,setGatewayBusy] = useState(false);
  const [uncertain,setUncertain] = useState(false);
  const fetcher = useCallback(
    () => previewSessionBill(restaurant.connection, { session: session.name, pos_profile: restaurant.posProfile, loyalty_points:points || undefined }),
    [restaurant.connection, restaurant.posProfile, session.name, points],
  );
  const preview = usePolledResource(JSON.stringify([session.name,restaurant.posProfile,points]), fetcher, { intervalMs: 0 });
  const [paying, setPaying] = useState(false);
  const [decision,decide]=useState<{key:string;pin:string} | null>(null);
  const [walkout, setWalkout] = useState<SessionBillDTO | null>(null);
  const output = useReceipt();
  const bill = preview.data;
  const currency = session.currency || restaurant.currency;
  const precision = restaurant.currencyPrecision;
  const money = (value: number | undefined) => formatMoney(value, currency, precision);

  if (!bill) {
    return (
      <Sheet onClose={onClose} title="Bill" visible>
        {preview.error ? (
          <>
            <Text style={{ color: palette.error }}>{preview.error}</Text>
            <Button onPress={() => void preview.refresh()}>Try again</Button>
            {!!points && <Button onPress={()=>setPoints(0)}>Clear loyalty points</Button>}
          </>
        ) : (
          <ActivityIndicator style={styles.loading} />
        )}
      </Sheet>
    );
  }

  if (walkout) return <WalkoutReview bill={walkout} onSettled={onSettled} back={() => { setWalkout(null); void preview.refresh(); }} />;
  if (bill.session.status === "Settling") return <Sheet visible title={`Bill · ${bill.invoice.name}`} onClose={onClose}>
    <VisitWorkflow bill={bill} changed={onClose} />
  </Sheet>;
  if (paying) {
    const key=JSON.stringify([restaurant.posProfile,bill.session.name,bill.session.customer,bill.session.receipt_kra_pin]);
    const gate=needsReceiptPin(restaurant.profile.ask_walkin_kra_pin,bill.session.customer_is_walkin,bill.invoice.tax_id);
    const receiptTaxId=restaurant.profile.ask_walkin_kra_pin && bill.session.customer_is_walkin
      ? (decision?.key===key?decision.pin:bill.session.receipt_kra_pin||undefined) : undefined;
    if(gate && receiptTaxId===undefined)return <ReceiptPinPrompt key={key} back={()=>setPaying(false)} choose={pin=>decide({key,pin})}/>;
    return (
      <PaymentStep
        receiptTaxId={receiptTaxId}
        bill={bill}
        currency={currency}
        onBack={() => setPaying(false)}
        onBillChanged={() => {
          setPaying(false);
          void preview.refresh();
        }}
        onClose={onClose}
        onSettled={onSettled}
        precision={precision}
      />
    );
  }

  const invoice = bill.invoice;
  const total = invoice.totals.rounded_total || invoice.totals.grand_total || 0;
  const taxes = (invoice.taxes ?? []).filter((row) => Number(row.tax_amount || 0) !== 0);
  const recovered = visitReceipts(bill, restaurant.paymentModes ?? [], precision);
  const blocked = gatewayBusy || uncertain || preview.isLoading || !!preview.error || !!recovered.error;

  return (
    <Sheet
      maxWidth={520}
      description={`${session.name} · ${session.customer_name}`}
      footer={
        <View style={{flex:1,flexDirection:"row",alignItems:"center",gap:spacing.sm}}>
          <IconButton icon="refresh" accessibilityLabel="Refresh bill" disabled={gatewayBusy || preview.isLoading} onPress={() => void preview.refresh()}/>
          {restaurant.canTakePayment ? (
            <Button
              disabled={bill.can_checkout === false || blocked || !restaurant.shiftReady || !!output.working}
              icon="cash-register"
              mode="contained"
              style={{flex:1}}
              onPress={() => setPaying(true)}
            >
              Checkout
            </Button>
          ) : null}
        </View>
      }
      onClose={gatewayBusy ? () => undefined : onClose}
      title="Unpaid bill"
      visible
    >
      {invoice.items.map((line, index) => (
        <View key={`${line.item_code}-${index}`} style={styles.row}>
          <Text style={[styles.qty, { color: palette.onSurface }]}>{line.qty}×</Text>
          <Text style={[styles.item, { color: palette.onSurface }]}>{line.item_name || line.item_code}</Text>
          <Text style={[styles.amount, { color: palette.onSurface }]}>{line.amount == null ? "—" : money(line.amount)}</Text>
        </View>
      ))}
      <View style={[styles.totals, { borderTopColor: palette.border }]}>
        <TotalRow label="Subtotal" value={money(invoice.totals.net_total)} />
        {taxes.map((row, index) => (
          <TotalRow key={`${row.description}-${index}`} label={row.description || "Tax"} value={money(row.tax_amount)} />
        ))}
        <TotalRow bold label="Total" value={money(total)} />
      </View>
      {session.status === "Open" && bill.fingerprint && (!points || !!bill.gateway_links?.length) ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          <Button mode="outlined" textColor={palette.onSurface} style={{flexGrow:1}} icon="printer" disabled={!!output.working || preview.isLoading} loading={output.working === "print"}
            onPress={() => void output.unpaidBill(session.name, bill.fingerprint, "print", preview.refresh)}>Print bill</Button>
          <Button mode="outlined" textColor={palette.onSurface} style={{flexGrow:1}} icon="share-variant" disabled={!!output.working || preview.isLoading} loading={output.working === "share"}
            onPress={() => void output.unpaidBill(session.name, bill.fingerprint, "share", preview.refresh)}>Share PDF</Button>
        </View>
      ) : null}
      {output.error ? <HelperText type="error">{output.error}</HelperText> : null}
      {restaurant.canTakePayment && bill.can_record_walkout && bill.session.status === "Open" &&
        <Button compact textColor={palette.error} labelStyle={{fontSize:typography.size.small}} style={{alignSelf:"flex-end"}} disabled={!restaurant.shiftReady || blocked || !!points || !!output.working || !walkoutAllowed(bill)}
          onPress={() => setWalkout(bill)}>Record walkout</Button>}
      {bill.checkout_block_reason ? (
        <Text style={[styles.notice, { backgroundColor: palette.warningSurface, color: palette.warning }]}>{bill.checkout_block_reason}</Text>
      ) : null}
      {bill.will_complete_preparation ? (
        <Text style={[styles.notice, { backgroundColor: palette.surfaceContainer, color: palette.onSurface }]}>
          Checking out completes the kitchen preparation still pending on this visit.
        </Text>
      ) : null}
      {restaurant.canTakePayment && <>
        <VisitLoyalty bill={bill} apply={setPoints} disabled={!!bill.gateway_links?.length || gatewayBusy || uncertain} />
        {(restaurant.paymentModes?.some(m=>m.payment_gateway) || !!bill.gateway_links?.length) &&
          <VisitGateway bill={bill} refresh={preview.refresh} onBusy={setGatewayBusy} onUncertain={setUncertain} stale={!!preview.error || preview.isLoading} />}
      </>}
      {!!preview.error && <Text accessibilityRole="alert">{preview.error} Refresh before checkout.</Text>}
      {restaurant.canTakePayment && !restaurant.shiftReady ? (
        <HelperText type="error">Open your shift before taking payment.</HelperText>
      ) : null}
      {!restaurant.canTakePayment ? (
        <HelperText type="info">Show this bill to the guest. A cashier takes the payment.</HelperText>
      ) : null}
    </Sheet>
  );
}

function walkoutBalance(bill: SessionBillDTO) {
  return Number(bill.invoice.totals.rounded_total || bill.invoice.totals.grand_total || 0) -
    (bill.gateway_links ?? []).reduce((sum, link) => sum + Number(link.amount), 0);
}
export function walkoutAllowed(bill: SessionBillDTO) {
  return !!bill.fingerprint && bill.can_checkout !== false && walkoutBalance(bill) > 0 &&
    (bill.gateway_links ?? []).every(link => ["Paid", "Authorized"].includes(link.status) && !link.handover_required && Number(link.amount) > 0);
}
function WalkoutReview({ bill, onSettled, back }: { bill: SessionBillDTO; onSettled: (s: SessionSettlementDTO) => void; back: () => void }) {
  const restaurant = useRestaurant();
  const pin = useRestaurantPin(restaurant.profile.enable_salesperson_pin && !restaurant.kitchenOnly);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const reasonRef = useRef<{ focus: () => void } | null>(null);
  const reasonInvalid = validationAttempted && !reason.trim();
  const running = useRef(false);
  async function submit() {
    if (running.current || !restaurant.shiftReady || !walkoutAllowed(bill)) return;
    setValidationAttempted(true);
    if (!reason.trim()) { reasonRef.current?.focus(); return; }
    running.current = true; setBusy(true); setError("");
    try {
      const credentials = pin.credentials();
      setAttempted(true);
      const settlement = await recordWalkout(restaurant.connection, {
        ...credentials, session: bill.session.name, pos_profile: restaurant.posProfile, fingerprint: bill.fingerprint, reason: reason.trim(),
      });
      pin.completed(); onSettled(settlement);
    } catch (e) {
      pin.failed(e);
      setError(restaurantErrorMessage(e, "Result unconfirmed. Retry this walkout or go back to review the bill."));
    } finally { running.current = false; setBusy(false); }
  }
  return <Sheet visible title="Record walkout" description={bill.session.customer_name || bill.session.customer}
    onClose={() => { if (!running.current) back(); }} footer={<>
      <Button disabled={busy} onPress={back}>Back to bill</Button>
      <Button mode="contained" disabled={busy || !restaurant.shiftReady || !walkoutAllowed(bill)} loading={busy} onPress={() => void submit()}>Confirm walkout</Button>
    </>}>
    <Text variant="titleMedium">Unpaid balance: {formatMoney(walkoutBalance(bill), bill.session.currency || restaurant.currency, restaurant.currencyPrecision)}</Text>
    <Text>No cash is recorded. Confirmed receipts stay allocated and the remaining amount is due from this customer. The table is released only when the invoice is submitted.</Text>
    <TextInput mode="outlined" label="Walkout reason" accessibilityLabel="Walkout reason" maxLength={500}
      ref={(input: { focus: () => void } | null) => { reasonRef.current = input; }}
      error={reasonInvalid}
      accessibilityHint={reasonInvalid ? "Enter a reason for the walkout." : undefined}
      disabled={busy || attempted} value={reason} onChangeText={setReason} />
    {reasonInvalid ? <HelperText type="error">Enter a reason for the walkout.</HelperText> : null}
    {!!error && <Text accessibilityRole="alert">{error}</Text>}
  </Sheet>;
}

export function PaymentStep({
  receiptTaxId,
  bill,
  currency,
  precision,
  onBack,
  onBillChanged,
  onSettled,
}: {
  receiptTaxId?: string;
  bill: SessionBillDTO;
  currency: string;
  precision: number;
  onBack: () => void;
  onBillChanged: () => void;
  onSettled: (settlement: SessionSettlementDTO) => void;
  onClose: () => void;
}) {
  const { palette } = useAppearance();
  const restaurant = useRestaurant();
  const wide = useWindowDimensions().width >= 1000;
  const total = bill.invoice.totals.rounded_total || bill.invoice.totals.grand_total || 0;
  const pin = useRestaurantPin(restaurant.profile.enable_salesperson_pin && !restaurant.kitchenOnly);
  const modes = manualPaymentModes(restaurant.paymentModes);
  const recovered = visitReceipts(bill, restaurant.paymentModes, precision);
  const [rows, setRows] = useState<PaymentRow[]>(() => recovered.remaining ? initialPaymentRows(restaurant.paymentModes, recovered.remaining, todayIso()) : []);
  const [fields,setFields] = useState<Record<string,string>>({});
  const pendingAttachmentUploads = useCheckoutUploads();
  const [detailsAttempted, setDetailsAttempted] = useState(false);
  const [address,setAddress] = useState("");
  const missing = restaurant.profile.checkout_fields?.find(f=>f.doctype===bill.invoice.doctype && f.required &&
    (f.fieldtype === "Check" ? fields[f.fieldname] !== "1" : !fields[f.fieldname]?.trim()));
  const inFlight = useRef(false);
  const [creditSale, setCreditSale] = useState(false);
  const [dueDate, setDueDate] = useState(todayIso());
  const [taxId, setTaxId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = summarizePayments(rows, restaurant.paymentModes, {
    total: recovered.remaining,
    precision,
    allowPartial: Boolean(restaurant.profile.allow_partial_payment),
    requireBankReference: Boolean(restaurant.profile.require_bank_payment_reference),
    isCreditSale: creditSale || !recovered.remaining,
  });
  const money = (value: number) => formatMoney(value, currency, precision);
  const creditError = creditPaymentError(creditSale, rows, (bill.gateway_links ?? []).length);
  const paymentDisabled = creditSale || submitting;
  const creditDisabled = submitting || (bill.gateway_links ?? []).length > 0;
  function toggleCredit() {
    if (creditDisabled || inFlight.current) return;
    const next = !creditSale;
    setCreditSale(next);
    setRows(next ? rows.map(row => ({ ...row, amount: "", reference_no: "" }))
      : recovered.remaining ? initialPaymentRows(restaurant.paymentModes, recovered.remaining, todayIso()) : []);
  }

  function updateMode(mode: string, patch: Partial<PaymentRow>) {
    if (paymentDisabled || inFlight.current) return;
    setRows(current => {
      const existing = current.find(row => row.mode === mode);
      return existing ? current.map(row => row.mode === mode ? { ...row, ...patch } : row)
        : [...current, { mode, amount: "", reference_no: "", reference_date: todayIso(), ...patch }];
    });
  }

  function allocateMode(mode: string) {
    if (paymentDisabled || inFlight.current) return;
    setRows(current => modes.map(entry => ({
      mode: entry.mode_of_payment, reference_no: current.find(row => row.mode === entry.mode_of_payment)?.reference_no ?? "",
      reference_date: todayIso(), amount: entry.mode_of_payment === mode ? String(recovered.remaining) : "",
    })));
  }

  async function submit() {
    if (creditError || recovered.error || inFlight.current || getPendingCheckoutUploads()) return;
    setDetailsAttempted(true);
    if (summary.error || missing) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      // The fingerprint ties payment to the reviewed bill; retrying with it never charges twice.
      const settlement = await checkoutSession(restaurant.connection, {
        ...pin.credentials(),
        session: bill.session.name,
        pos_profile: restaurant.posProfile,
        fingerprint: bill.fingerprint,
        payments: [...recovered.payments, ...summary.payments],
        checkout_fields: fields, shipping_address_name: address || undefined,
        loyalty_points: bill.invoice.loyalty_points || undefined,
        is_credit_sale: creditSale || undefined,
        due_date: creditSale ? dueDate : undefined,
        tax_id: receiptTaxId ?? (taxId.trim() || undefined),
      });
      pin.completed();
      onSettled(settlement);
    } catch (caught) {
      pin.failed(caught);
      const code = restaurantErrorCode(caught);
      if (code === "SESSION_BILL_CHANGED") {
        onBillChanged();
        return;
      }
      if (code === "SESSION_NOT_OPEN" || code === "SESSION_PAYMENT_UNRESOLVED" || code === "SESSION_PAYMENT_HANDOVER_REQUIRED") { onBillChanged(); return; }
      setError(restaurantErrorMessage(caught, "Checkout failed. You can retry safely."));
    } finally {
      setSubmitting(false);
      inFlight.current = false;
    }
  }

  return (
    <CheckoutWorkflowFrame
      reference={bill.session.name}
      locked={submitting}
      onBack={onBack}
      footer={<Button disabled={Boolean(pendingAttachmentUploads || creditError || recovered.error || submitting)}
        loading={submitting} mode="contained" contentStyle={{ minHeight: 48 }} onPress={() => void submit()}>
        {creditSale ? "Complete credit sale" : "Complete sale"}
      </Button>}
      summary={<CheckoutSection title="Invoice summary" alwaysOpen={wide}
        subtitle={`${bill.session.customer_name || bill.session.customer || ""} · ${bill.invoice.items.length} items`}>
        {bill.invoice.items.map((line, index) => <View key={`${line.item_code}-${index}`} style={[styles.row, { borderBottomWidth: 1, borderColor: palette.border, paddingVertical: 8 }]}>
          <Text style={[styles.item, { color: palette.onSurface }]}>{line.item_name || line.item_code}</Text>
          <Text style={{ color: palette.onSurfaceMuted }}>{line.qty}×</Text>
          <Text style={[styles.amount, { color: palette.onSurface }]}>{line.amount == null ? "—" : money(line.amount)}</Text>
        </View>)}
        {bill.invoice.totals.net_total != null && <TotalRow label="Subtotal" value={money(bill.invoice.totals.net_total)} />}
        {bill.invoice.totals.total_taxes_and_charges != null && <TotalRow label="Taxes" value={money(bill.invoice.totals.total_taxes_and_charges)} />}
        <TotalRow bold label="Grand total" value={money(total)} />
      </CheckoutSection>}
    >
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: spacing.sm }}>
          <Text style={{ color: palette.onSurfaceMuted }}>Total payable</Text>
          <Text style={{ color: palette.onSurface, fontFamily: typography.fontFamily.semibold, fontSize: 20, fontVariant: ["tabular-nums"] }}>{money(total)}</Text>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
          <View style={{ flexGrow: 1 }}><Text style={{ color: palette.onSurfaceMuted }}>Allocated</Text><Text style={{ fontVariant: ["tabular-nums"], color: palette.onSurface }}>{money(summary.paid + recovered.allocated)}</Text></View>
          <View style={{ flexGrow: 1 }}><Text style={{ color: palette.onSurfaceMuted }}>Remaining</Text><Text style={{ fontVariant: ["tabular-nums"], color: palette.onSurface }}>{money(summary.remaining)}</Text></View>
        </View>
        {!!recovered.allocated && <TotalRow label="Verified gateway payments" value={money(recovered.allocated)} />}
        {summary.change ? <TotalRow bold label="Change" value={money(summary.change)} /> : null}
      </View>
      <View style={{ gap: spacing.sm }}>
        {modes.map(mode => {
          const row = rows.find(entry => entry.mode === mode.mode_of_payment);
          return <View key={mode.mode_of_payment} style={{ gap: spacing.sm }}>
            <CheckoutPaymentControl mode={mode.mode_of_payment} currency={currency} amount={row?.amount ?? ""}
              disabled={paymentDisabled || !recovered.remaining}
              selected={Number(row?.amount) > 0 && Number(row?.amount) === recovered.remaining && rows.every(entry => entry.mode === mode.mode_of_payment || !Number(entry.amount))}
              onChange={amount => updateMode(mode.mode_of_payment, { amount })}
              onAllocate={() => allocateMode(mode.mode_of_payment)} />
            {restaurant.profile.require_bank_payment_reference && mode.requires_reference && !!row?.amount.trim() && <TextInput
              error={detailsAttempted && !row.reference_no.trim()}
              accessibilityHint={detailsAttempted && !row.reference_no.trim() ? "Enter the transaction reference." : undefined}
              disabled={paymentDisabled} autoCapitalize="characters" dense label="Transaction reference"
              accessibilityLabel={`${mode.mode_of_payment} transaction reference`} mode="outlined"
              value={row.reference_no} onChangeText={reference_no => updateMode(mode.mode_of_payment, { reference_no })} />}
          </View>;
        })}
      </View>
      {!modes.length && recovered.remaining > 0 && !creditSale ? <Text style={{ color: palette.onSurfaceMuted }}>{restaurant.paymentModes.some(mode => mode.payment_gateway)
        ? "Return to the bill to verify a gateway payment." : "No payment methods are available for this POS Profile."}</Text> : null}
      {!!recovered.error && <HelperText type="error">{recovered.error}</HelperText>}
      {restaurant.profile.allow_credit_sales ? (
        <Pressable accessibilityRole="switch" accessibilityLabel="Credit sale" accessibilityState={{ checked: creditSale, disabled: creditDisabled }}
          disabled={creditDisabled} onPress={toggleCredit} style={styles.switchRow}>
          <Text style={[styles.item, { color: palette.onSurface }]}>Credit sale</Text>
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <Switch disabled={creditDisabled} value={creditSale} />
          </View>
        </Pressable>
      ) : null}
      {creditSale ? <TextInput dense label="Due date (YYYY-MM-DD)" mode="outlined" onChangeText={setDueDate} value={dueDate} /> : null}
      <CheckoutSection title="Additional invoice details" forceOpen={Boolean(missing)}>
      {receiptTaxId !== undefined ? <Text>{receiptTaxId ? "Receipt KRA PIN: "+receiptTaxId : "Receipt without KRA PIN"}</Text> :
        <TextInput dense label="Customer tax ID (optional)" mode="outlined" onChangeText={setTaxId} value={taxId} />}
      <VisitFields bill={bill} fields={fields} setFields={setFields} address={address} setAddress={setAddress}
        disabled={submitting} invalidFieldname={detailsAttempted ? missing?.fieldname : undefined} />
      {!!missing && <HelperText type="info">Complete {missing.label} before checkout.</HelperText>}
      </CheckoutSection>
      {creditError ? <HelperText type="error">{creditError}</HelperText> : null}
      {summary.error && (detailsAttempted || rows.some((row) => row.amount.trim())) ? <HelperText type={detailsAttempted ? "error" : "info"}>{summary.error}</HelperText> : null}
      {error ? <HelperText type="error">{error}</HelperText> : null}
    </CheckoutWorkflowFrame>
  );
}

function TotalRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  const { palette } = useAppearance();
  const font = bold ? typography.fontFamily.semibold : typography.fontFamily.regular;
  return (
    <View style={[styles.totalRow, bold && {borderTopWidth:1,borderColor:palette.border,paddingTop:spacing.sm,marginTop:spacing.xs}]}>
      <Text style={{ flex:1, color: bold ? palette.onSurface : palette.onSurfaceMuted, fontFamily: font, fontSize:bold ? 18 : typography.size.small }}>{label}</Text>
      <Text style={{ flexShrink:1,textAlign:"right",fontVariant:["tabular-nums"],color: bold ? palette.onSurface : palette.onSurfaceMuted, fontFamily: font, fontSize:bold ? 18 : typography.size.small }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { flexShrink:1, textAlign:"right",fontVariant:["tabular-nums"],fontFamily: typography.fontFamily.medium, fontSize: typography.size.small },
  flex: { flex: 1 },
  item: { flex: 1, fontFamily: typography.fontFamily.medium, fontSize: typography.size.small },
  loading: { padding: spacing.lg },
  notice: { borderRadius: radii.md, overflow: "hidden", padding: spacing.sm },
  payment: { borderRadius: radii.lg, borderWidth: 1, gap: spacing.xs, padding: spacing.sm },
  paymentHeader: { alignItems: "center", flexDirection: "row" },
  qty: { fontFamily: typography.fontFamily.semibold, minWidth: 30 },
  reference: { flexDirection: "row", gap: spacing.xs },
  row: { flexDirection: "row", gap: spacing.xs },
  switchRow: { alignItems: "center", flexDirection: "row" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", gap:spacing.sm },
  totals: { borderTopWidth: 1, gap: 4, marginTop: spacing.xs, paddingTop: spacing.xs },
});
