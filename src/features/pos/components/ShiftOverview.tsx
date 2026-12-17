import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Button, Text } from "react-native-paper";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { typography } from "@/theme/tokens";
import { formatPosCurrency } from "../currency";
import type { PosClosingPreview } from "../types";

export function ShiftOverview({ profile, preview, currency, precision, loading, error, disabled, refresh, close, cashOperations, status, onReviewInvoice }: {
  onReviewInvoice?: (name: string) => void;
  status?: string;
  profile: string; preview: PosClosingPreview | null; currency: string; precision: number;
  loading: boolean; error?: string | null; disabled: boolean; refresh: () => void; close: () => void;
  cashOperations?: ReactNode;
}) {
  const palette = useSellingPalette();
  const wide = useWindowDimensions().width >= 768;
  const money = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value)
    ? formatPosCurrency(value, currency, precision) : "Unavailable";
  const activity = preview?.payment_activity;
  const action = <Button mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary} accessibilityLabel="Close POS shift" disabled={disabled || preview?.can_close === false} onPress={close} contentStyle={{ minHeight: 44 }} style={{ borderRadius: 8 }}>Close shift</Button>;
  const operations = cashOperations && <View style={styles.section}><Text style={[styles.title, { color: palette.onSurface }]}>Cash operations</Text>{cashOperations}</View>;
  return <View style={{ flex: 1, backgroundColor: palette.surface }}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <View style={{ flex: 1, gap: 4 }}><Text style={[styles.title, { color: palette.onSurface }]}>Shift overview</Text><Text style={{ color: palette.onSurface }}>{profile}</Text><Text style={{ fontSize: 12, color: palette.onSurfaceMuted }}>{preview?.opening_entry}</Text></View>
        {status && <Text style={{ color: status === "OPEN" ? palette.success : palette.onSurfaceMuted, fontSize: 12, paddingTop: 8 }}>{status === "OPEN" ? "Active" : status.replaceAll("_", " ")}</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh shift totals" accessibilityState={{ disabled: loading, busy: loading }} disabled={loading} onPress={refresh} style={[styles.iconButton, { borderColor: palette.border }]}>
          {loading ? <ActivityIndicator color={palette.primary} /> : <MaterialCommunityIcons name="refresh" size={20} color={palette.onSurface} />}
        </Pressable>
        {wide && preview && action}
      </View>
      {!!error && <View accessibilityRole="alert" style={{ padding: 12, backgroundColor: palette.errorSurface, borderRadius: 8 }}><Text style={{ color: palette.error }}>{error}</Text><Button accessibilityLabel="Retry closing preview" onPress={refresh}>Retry</Button></View>}
      {loading && <Text accessibilityRole="progressbar" style={{ color: palette.onSurfaceMuted }}>Loading shift totals…</Text>}
      {preview && <>
        {preview.can_close === false && <View style={{ gap: 12, padding: 12, borderWidth: 1, borderColor: palette.border, borderRadius: 8 }}>
          <Text style={[styles.title, { color: palette.onSurface }]}>Sales needing attention</Text>
          <Text style={{ color: palette.onSurfaceMuted }}>These sales must finish submitting before you close the shift. Totals below include submitted invoices only.</Text>
          {preview.checkout_blockers?.map(row => <View key={row.name} style={{ gap: 8, borderTopWidth: 1, borderColor: palette.borderSubtle, paddingTop: 12 }}>
            <Text style={{ fontWeight: "600", color: palette.onSurface }}>{row.name}</Text>
            <Text style={{ color: palette.onSurfaceMuted }}>{row.status}</Text>
            <Text style={{ color: palette.onSurface }}>{row.error || "Submission is pending. Refresh totals to check its progress."}</Text>
            {onReviewInvoice && <Button mode="outlined" onPress={() => onReviewInvoice(row.name)}>Review invoice</Button>}
          </View>)}
          {preview.checkout_blockers_restricted && <Text>Some pending sales require a manager with invoice access to review them.</Text>}
          {preview.checkout_blockers_more && <Text>More pending sales remain. Review the checkout queue and refresh after resolving these.</Text>}
        </View>}
        <View style={[styles.overview, { backgroundColor: palette.surfaceContainer, flexDirection: wide ? "row" : "column" }]}>
          <View style={{ flex: wide ? 2 : undefined, gap: 4 }}><Text style={ { color: palette.onSurfaceMuted }}>Grand total</Text><Text style={[styles.grand, { color: palette.onSurface }]}>{money(preview.grand_total)}</Text></View>
          <View style={{ flex: wide ? 2 : undefined, flexDirection: "row", gap: 16 }}>
            <View style={{ flex: 1, gap: 4 }}><Text style={{ fontSize: 12, color: palette.onSurfaceMuted }}>Net sales</Text><Text style={[styles.amount, { color: palette.onSurface }]}>{money(preview.net_total)}</Text></View>
            <View style={{ flex: 1, gap: 4 }}><Text style={{ fontSize: 12, color: palette.onSurfaceMuted }}>Invoices</Text><Text style={[styles.amount, { color: palette.onSurface }]}>{preview.invoice_count ?? "Unavailable"}</Text></View>
          </View>
        </View>
        <View style={{ flexDirection: wide ? "column-reverse" : "column", gap: 20 }}>
        {operations}
        <View style={{ flexDirection: wide ? "row" : "column", gap: 20 }}>
          <View style={[styles.section, { flex: wide ? 1 : undefined }]}><Text style={[styles.title, { color: palette.onSurface }]}>Payment activity</Text>
            <StatementRow label="Checkout collections" value={money(activity?.sales_collected)} />
            <StatementRow label="Old invoice payments" value={money(activity?.outstanding_invoice_payments)} />
            <StatementRow label="Customer advances" value={money(activity?.customer_advances)} />
            <StatementRow label="Cash received" value={money(activity?.cash_received)} total />
          </View>
          <View style={{ flex: wide ? 1 : undefined }}><Expandable title="Credit activity" summary={money(activity?.credit_outstanding)} wide={wide}>
            <StatementRow label="Credit sales" value={money(activity?.credit_sales)} />
            <StatementRow label="Credit outstanding" value={money(activity?.credit_outstanding)} />
            <StatementRow label="Credits reconciled" value={money(activity?.reconciled_existing_credits)} />
            <Text style={{ fontSize: 12, color: palette.onSurfaceMuted }}>Credit sales count as sales; only deposits count as collections. Reconciled credits are allocations, not new receipts.</Text>
          </Expandable></View>
        </View>
        </View>
        <Expandable title="Sales in this shift" summary={String(preview.invoice_count ?? "Unavailable")} wide={wide}>
          {wide && <View style={styles.tableRow}>{["Invoice", "Customer", "Date & time", "Grand total"].map((label, i) => <Text key={label} style={{ flex: 1, fontSize: 12, color: palette.onSurfaceMuted, textAlign: i === 3 ? "right" : "left" }}>{label}</Text>)}</View>}
          {preview.invoices?.length ? <View>
            {preview.invoices.map(invoice => <View key={invoice.doctype + invoice.name} style={[styles.tableRow, { borderBottomWidth: 1, borderColor: palette.borderSubtle }]}>
              {wide ? <>
                <Text style={{ flex: 1, color: palette.onSurface }}>{invoice.name}{invoice.is_return ? " (Return)" : ""}</Text>
                <Text style={{ flex: 1, color: palette.onSurface }}>{invoice.customer || "—"}</Text>
                <Text style={{ flex: 1, color: palette.onSurfaceMuted }}>{shiftDateTime(invoice.posting_date, invoice.posting_time)}</Text>
              </> : <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: palette.onSurface, fontWeight: "600" }}>{invoice.customer || "—"}</Text>
                <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>{invoice.name}{invoice.is_return ? " · Return" : ""}</Text>
                <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>{shiftDateTime(invoice.posting_date, invoice.posting_time)}</Text>
              </View>}
              <Text style={[styles.amount, { flex: wide ? 1 : undefined, maxWidth: wide ? undefined : "50%", textAlign: "right", color: palette.onSurface }]}>{money(invoice.grand_total)}</Text>
            </View>)}
          </View> : <Text style={{ color: palette.onSurfaceMuted }}>No submitted invoices in this shift yet.</Text>}
        </Expandable>
      </>}
    </ScrollView>
    {!wide && preview && <View style={{ padding: 12, borderTopWidth: 1, borderColor: palette.borderSubtle, backgroundColor: palette.surface }}>{action}</View>}
  </View>;
}

function StatementRow({ label, value, total = false }: { label: string; value: string; total?: boolean }) {
  const p = useSellingPalette();
  return <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8, paddingTop: total ? 12 : 0, borderTopWidth: total ? 1 : 0, borderColor: p.borderSubtle }}>
    <Text style={{ flexShrink: 1, color: total ? p.onSurface : p.onSurfaceMuted, fontFamily: total ? typography.fontFamily.semibold : typography.fontFamily.regular }}>{label}</Text>
    <Text style={{ marginLeft: "auto", textAlign: "right", fontVariant: ["tabular-nums"], color: p.onSurface, fontFamily: total ? typography.fontFamily.semibold : typography.fontFamily.regular }}>{value}</Text>
  </View>;
}

function Expandable({ title, summary, children, wide }: { title: string; summary: string; children: ReactNode; wide: boolean }) {
  const [open, setOpen] = useState(false);
  const p = useSellingPalette();
  return <View style={{ gap: 12, borderTopWidth: wide ? 0 : 1, borderColor: p.borderSubtle }}>
    {wide ? <Text style={[styles.title, { color: p.onSurface }]}>{title}</Text> : <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingTop: 8 }}>
      <Text style={[styles.title, { flex: 1, color: p.onSurface }]}>{title}</Text><Text style={{ flexShrink: 1, textAlign: "right", color: p.onSurface, fontVariant: ["tabular-nums"] }}>{summary}</Text><MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={18} color={p.onSurfaceMuted} />
    </Pressable>}
    {(wide || open) && children}
  </View>;
}

export function shiftDateTime(date?: string | null, time?: string | null) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || "");
  const day = match ? `${match[3]}/${match[2]}/${match[1]}` : date || "—";
  return time ? `${day} · ${time.split(".")[0].slice(0, 5)}` : day;
}
const styles = StyleSheet.create({
  content: { padding: 16, gap: 20, maxWidth: 1120, width: "100%", alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  title: { fontSize: 16, fontFamily: typography.fontFamily.semibold },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 8 },
  overview: { padding: 16, gap: 16, borderRadius: 12 },
  grand: { fontSize: 24, fontFamily: typography.fontFamily.semibold, fontVariant: ["tabular-nums"] },
  amount: { fontSize: 14, fontFamily: typography.fontFamily.semibold, fontVariant: ["tabular-nums"] },
  section: { gap: 12 },
  tableRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 12 },
});
