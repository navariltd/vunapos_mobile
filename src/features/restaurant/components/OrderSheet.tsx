import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import { PosUomPickerSheet } from "@/features/pos/components/PosUomPickerSheet";
import { LinePricing } from "./LinePricing";
import { BatchAllocationEditor, SerialAllocationEditor } from "@/features/pos/components/StockAllocationEditors";
import type { PosPricingOverride } from "@/features/pos/types";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { Button, IconButton, Text, TextInput } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";

import { PosCartBody, PosCartFooter, PosCartHeader } from "@/features/pos/components/PosCartLayout";
import { formatMoney } from "@/features/restaurant/format";
import { MAX_NOTE_LENGTH, type OrderDraft, type UnsentLine } from "@/features/restaurant/logic/orderDraft";
import type { InvoiceDTO, LineTracking, MenuItemDTO } from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

function LineStock({line, listed, posProfile, disabled, onApply}: {
  line: UnsentLine; listed?: MenuItemDTO; posProfile: string; disabled: boolean; onApply: (tracking: LineTracking)=>void;
}) {
  const [expanded, setExpanded] = useState(false);
  const meta = listed ?? line.stockSelection;
  if (!meta || listed?.is_qsr || (!meta.has_batch_no && !meta.has_serial_no)) return null;
  const serial = !!meta.has_serial_no;
  const count = serial ? line.serial_allocations?.length : line.batch_allocations?.length;
  const label = serial ? "Serial numbers" : "Batches";
  const factor = meta.uoms?.find(option => option.uom === line.uom)?.conversion_factor ?? meta.conversion_factor ?? 1;
  const item = {...line, conversion_factor:factor};
  const apply = (tracking: LineTracking) => { setExpanded(false); onApply(tracking); };
  return <View>
    <Button compact disabled={disabled} icon={expanded ? "chevron-up" : "chevron-down"}
      accessibilityLabel={`${label} for ${line.item_name}`} onPress={()=>setExpanded(!expanded)}>
      {label} · {line.trackingNeedsReview ? "Review selection" : count ? `${count} selected` : "Automatic"}
    </Button>
    {expanded && <><Text variant="bodySmall">Required: {line.qty * factor} {meta.stock_uom ?? line.uom}</Text>
      {serial ? <>
        <SerialAllocationEditor item={item} disabled={disabled} posProfile={posProfile}
          onSave={serial_allocations=>apply({serial_allocations})}/>
        <Button disabled={disabled} onPress={()=>apply({})}>Use automatic</Button>
      </> : <BatchAllocationEditor item={item} disabled={disabled} posProfile={posProfile}
        onSave={batch_allocations=>apply({batch_allocations})}/>}
    </>}
  </View>;
}

type OrderSheetProps = {
  approval?: import("react").ReactNode;
  visible: boolean;
  draft: OrderDraft;
  /** The server's bill for exactly this round, or null while it is being checked. */
  invoice: InvoiceDTO | null;
  localSubtotal: number;
  currency: string;
  precision: number;
  title: string;
  busy: boolean;
  checking: boolean;
  stockChanged?: boolean;
  pendingQuantities?: ReadonlyMap<string, number>;
  readOnly: boolean;
  onClose: () => void;
  onQty: (lineId: string, qty: number) => void;
  menuItems?: MenuItemDTO[];
  onUom: (lineId: string, uom: string) => void;
  onPricing: (lineId: string, override?: PosPricingOverride) => void;
  onTracking: (lineId: string, value: LineTracking) => void;
  allowRate?: boolean;
  allowDiscount?: boolean;
  onNote: (lineId: string, note: string) => void;
  onRemove: (lineId: string) => void;
  onOrderNote: (note: string) => void;
  onClear: () => void;
  onPlace: () => void;
};

/** The round being taken: lines waiting to be sent, their notes, and the running bill. */
export function OrderSheet({
  approval,
  visible,
  draft,
  invoice,
  localSubtotal,
  currency,
  precision,
  title,
  busy,
  checking,
  stockChanged,
  pendingQuantities,
  readOnly,
  onClose,
  onQty,
  menuItems,
  onUom,
  onPricing,
  onTracking,
  allowRate = false,
  allowDiscount = false,
  onNote,
  onRemove,
  onOrderNote,
  onClear,
  onPlace,
}: OrderSheetProps) {
  const { palette } = useAppearance();
  const locked = readOnly || busy;
  const [picker, setPicker] = useState<string | null>(null);
  const byCode = new Map(menuItems?.map(item => [item.item_code,item]));
  const picked = draft.unsent.find(row => row.line_id === picker);
  const options = picked && byCode.get(picked.item_code)?.uoms?.filter(option => option.conversion_factor > 0);
  const money = (value: number | undefined) => formatMoney(value, currency, precision);
  const taxes = (invoice?.taxes ?? []).filter((row) => Number(row.tax_amount || 0) !== 0);

  return (
    <Modal animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet" visible={visible}>
      <SafeAreaView edges={["top", "bottom"]} style={[styles.root, { backgroundColor: palette.background }]}>
        {approval ?? <>
        <PosCartHeader subtitle={title} onBack={onClose} action={draft.unsent.length > 0 && !locked ? (
          <Button compact mode="text" onPress={onClear} textColor={palette.error}>Clear</Button>
        ) : null} />
        <PosCartBody>
          {draft.unsent.length ? (
            draft.unsent.map((line) => (
              <View key={line.line_id} style={[styles.line, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                <View style={styles.lineTop}>
                  <View style={styles.lineName}>
                    <Text style={[styles.itemName, { color: palette.onSurface }]}>{line.item_name}</Text>
                    {(byCode.get(line.item_code)?.uoms?.filter(option => option.conversion_factor > 0).length ?? 0) > 1 ? (
                      <Button compact icon="chevron-down" disabled={locked || checking} accessibilityLabel={`Change selling unit for ${line.item_name}`} onPress={() => setPicker(line.line_id)}>
                        {line.uom || byCode.get(line.item_code)?.uom || "Selling unit"}
                      </Button>
                    ) : line.uom ? <Text variant="bodySmall">{line.uom}</Text> : null}
                    {line.modifiers?.length ? (
                      <Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>
                        {line.modifiers.map((choice) => choice.label).join(" · ")}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.stepper}>
                    <IconButton
                      accessibilityLabel={`Remove one ${line.item_name}`}
                      disabled={locked}
                      icon={line.qty > 1 ? "minus" : "delete-outline"}
                      iconColor={line.qty > 1 ? undefined : palette.error}
                      mode="outlined"
                      onPress={() => (line.qty > 1 ? onQty(line.line_id, line.qty - 1) : onRemove(line.line_id))}
                      size={16}
                    />
                    <Text style={[styles.qty, { color: palette.onSurface }]}>{line.qty}</Text>
                    <IconButton
                      accessibilityLabel={`Add one ${line.item_name}`}
                      disabled={locked}
                      icon="plus"
                      mode="outlined"
                      onPress={() => onQty(line.line_id, line.qty + 1)}
                      size={16}
                    />
                  </View>
                </View>
                {menuItems && <LineStock key={line.uom + ":" + line.qty} line={line} listed={byCode.get(line.item_code)}
                  posProfile={draft.pos_profile} disabled={locked || checking || !!draft.placement}
                  onApply={value=>onTracking(line.line_id,value)}/>}
                {(allowRate || allowDiscount) && <LinePricing key={line.uom} name={line.item_name} value={line.pricing_override}
                  allowRate={allowRate} allowDiscount={allowDiscount} disabled={locked || checking || !!draft.placement}
                  currency={currency} precision={precision} onApply={override=>onPricing(line.line_id,override)}/>}
                <TextInput
                  dense
                  disabled={locked}
                  label="Note for the kitchen"
                  maxLength={MAX_NOTE_LENGTH}
                  mode="outlined"
                  onChangeText={(value) => onNote(line.line_id, value)}
                  value={line.note}
                />
              </View>
            ))
          ) : !pendingQuantities?.size ? (
            <View style={styles.empty}>
              <MaterialCommunityIcons color={palette.onSurfaceMuted} name="silverware-fork-knife" size={32} />
              <Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>Tap menu items to add them to this order.</Text>
            </View>
          ) : null}
          {pendingQuantities && Array.from(pendingQuantities, ([code, qty]) => (
            <Text key={code} style={[styles.meta, { color: palette.onSurfaceMuted }]}>
              {qty} × {byCode.get(code)?.item_name || code} · Checking…
            </Text>
          ))}
          {draft.unsent.length ? (
            <TextInput
              disabled={locked}
              label="Order note"
              maxLength={MAX_NOTE_LENGTH}
              mode="outlined"
              multiline
              onChangeText={onOrderNote}
              value={draft.headerEdits.order_note ?? draft.header.order_note}
            />
          ) : null}
        </PosCartBody>
        {draft.unsent.length ? (
          <PosCartFooter>
            {stockChanged && <Text accessibilityRole="alert" style={{color:palette.error}}>
              Stock changed. Reduce the quantity in this round before placing the order.
            </Text>}
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 4, paddingTop: spacing.sm }}>
            {invoice ? (
              <>
                <Row label="Subtotal" value={money(invoice.totals.net_total)} />
                {taxes.map((row, index) => (
                  <Row key={`${row.description}-${index}`} label={row.description || "Tax"} value={money(row.tax_amount)} />
                ))}
                <Row bold label="Total" value={money(invoice.totals.rounded_total || invoice.totals.grand_total)} />
              </>
            ) : (
              <Row label={checking ? "Checking prices…" : "Estimated subtotal"} value={money(localSubtotal)} />
            )}
            </ScrollView>
            <Button
              disabled={locked || checking}
              icon="send"
              loading={busy}
              mode="contained"
              onPress={onPlace}
              style={styles.place}
            >
              Place order
            </Button>
          </PosCartFooter>
        ) : null}
        </>}
        {visible && !approval && !locked && picked && options && options.length > 1 && (
          <PosUomPickerSheet visible itemName={picked.item_name} options={options} selectedUom={picked.uom}
            onDismiss={() => setPicker(null)}
            onSelect={uom => {setPicker(null); if (!checking && uom !== picked.uom) onUom(picked.line_id, uom)}}/>
        )}
      </SafeAreaView>
    </Modal>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  const { palette } = useAppearance();
  const style = { color: palette.onSurface, fontFamily: bold ? typography.fontFamily.semibold : typography.fontFamily.regular };
  return (
    <View style={styles.row}>
      <Text style={[styles.rowText, style]}>{label}</Text>
      <Text style={[styles.rowText, style]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xxxl },
  itemName: { fontFamily: typography.fontFamily.semibold, fontSize: typography.size.body },
  line: { borderRadius: radii.lg, borderWidth: 1, gap: spacing.xs, padding: spacing.sm },
  lineName: { flex: 1, gap: 2 },
  lineTop: { alignItems: "center", flexDirection: "row", gap: spacing.xs },
  meta: { fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
  place: { marginTop: spacing.xs },
  qty: { fontFamily: typography.fontFamily.semibold, fontSize: 16, minWidth: 22, textAlign: "center" },
  root: { flex: 1 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  rowText: { fontSize: typography.size.body },
  stepper: { alignItems: "center", flexDirection: "row" },
});
