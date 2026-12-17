import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, TextInput, useWindowDimensions, View } from "react-native";
import { ActivityIndicator, Button, IconButton, Text } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { ScrollableTabs } from "@/components/layout/ScrollableTabs";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { OutlinedInput } from "@/components/forms/OutlinedInput";
import { useHistoryPages } from "@/features/pos/hooks/useHistoryPages";
import { getPosStatusPresentation } from "@/features/pos/status";
import { createStatusStyles } from "@/features/pos/components/PosInvoiceListItem";
import type { PosInvoiceStatus } from "@/features/pos/types";
import { useSellingPalette } from "@/theme/useSellingPalette";
import type { Cap, Read, StockHistoryNav } from "./StockLauncher";

export const stockTabs = (cap: Cap) => [
  { id: "requests:draft", label: "Draft Requests", allowed: cap.can_view_requests },
  { id: "requests:submitted", label: "Submitted Requests", allowed: cap.can_view_requests },
  { id: "transit:draft", label: "Incoming Transfers", allowed: cap.can_receive },
  { id: "entries:draft", label: "Draft Stock Entries", allowed: cap.can_view_entries },
  { id: "entries:submitted", label: "Submitted Stock Entries", allowed: cap.can_view_entries },
].filter(tab => tab.allowed);
type Row = { name: string; docstatus?: number; posting_date?: string; posting_time?: string; transaction_date?: string; schedule_date?: string; stock_entry_type?: string; display_status?: string; receipt_status?: string; workflow_enabled?: boolean; from_warehouse?: string };
type Filters = { query: string; from_date: string; to_date: string; progress: string; transit_warehouse: string };
const empty: Filters = { query: "", from_date: "", to_date: "", progress: "", transit_warehouse: "" };
const dateLabel = (value?: string) => value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
const dateValue = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
export function filterLoadedEntries(rows: Row[], filters: Filters) {
  return rows.filter(row => (!filters.query || [row.name, row.stock_entry_type].some(value => value?.toLowerCase().includes(filters.query.toLowerCase())))
    && (!filters.from_date || (row.posting_date || "") >= filters.from_date)
    && (!filters.to_date || (row.posting_date || "") <= filters.to_date));
}
export function StockHistory({ cap, read, focused, nav }: { cap: Cap; read: Read; focused: boolean; nav?: StockHistoryNav }) {
  const [saved, setSaved] = useState(() => nav?.restore() || "");
  const tabs = stockTabs(cap);
  const active = tabs.some(tab => tab.id === saved) ? saved : tabs[0]?.id;
  return <View style={{ flex: 1 }}>
    <ScrollableTabs tabs={tabs} active={active || ""} onSelect={tab => { setSaved(tab); nav?.remember(tab); }} testID="stock-document-tabs"/>
    {active ? <Transactions key={active} tab={active} read={read} focused={focused} nav={nav}/> : <Text>No stock history is available with your permissions.</Text>}
  </View>;
}
function Transactions({ tab, read, focused, nav }: { tab: string; read: Read; focused: boolean; nav?: StockHistoryNav }) {
  const palette = useSellingPalette();
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const [kind, state] = tab.split(":");
  const manual = kind === "entries", transit = kind === "transit", submitted = state === "submitted";
  const [filters, setFilters] = useState(empty), [draft, setDraft] = useState(empty), [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [datePicker, setDatePicker] = useState<"from_date" | "to_date" | null>(null);
  const [start, setStart] = useState(0), [revision, refresh] = useState(0);
  const scope = JSON.stringify([tab, manual ? null : filters, revision]);
  const key = JSON.stringify([scope, start]);
  const [response, setResponse] = useState<{ key: string; rows: Row[]; error?: string } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => { if (query !== filters.query) { setFilters(current => ({ ...current, query })); if (!manual) setStart(0); } }, 300);
    return () => clearTimeout(timer);
  }, [query, filters.query, manual]);
  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    void read<Row[]>(manual ? "pos_stock_entries" : transit ? "list_transit" : "list_requests", {
      start: String(start), ...(transit ? {} : { docstatus: submitted ? "1" : "0" }),
      ...(!manual ? { ...(filters.query ? { query: filters.query } : {}), ...(filters.from_date ? { from_date: filters.from_date } : {}), ...(filters.to_date ? { to_date: filters.to_date } : {}), ...(transit ? { ...(filters.progress ? { progress: filters.progress } : {}), ...(filters.transit_warehouse ? { transit_warehouse: filters.transit_warehouse } : {}) } : {}) } : {}),
    }, controller.signal).then(rows => {
      if (!controller.signal.aborted) setResponse({ key, rows });
    }).catch(error => {
      if (!controller.signal.aborted) setResponse({ key, rows: [], error: error instanceof Error ? error.message : "Unable to load stock transactions." });
    });
    return () => controller.abort();
  }, [read, focused, key, start, manual, transit, submitted, filters.query, filters.from_date, filters.to_date, filters.progress, filters.transit_warehouse]);
  const page = useMemo(() => response?.key === key && !response.error ? { invoices: response.rows.slice(0, 20), has_more: response.rows.length > 20 } : null, [response, key]);
  const { data, loadedStart } = useHistoryPages(scope, start, page);
  const error = response?.key === key ? response.error : null;
  const loading = !error && (!page || loadedStart !== start);
  const rows = manual ? filterLoadedEntries(data?.invoices || [], filters) : data?.invoices || [];
  const count = [filters.from_date, filters.to_date, filters.progress, filters.transit_warehouse].filter(Boolean).length;
  const openFilters = () => { setDraft(filters); setFiltersOpen(true); };
  const refreshList = () => { setStart(0); refresh(value => value + 1); };
  const loadMore = () => { if (focused && !loading && !error && data?.has_more) setStart(current => current === loadedStart ? current + 20 : current); };
  const muted = { color: palette.onSurfaceMuted, fontSize: 12 };
  return <View style={{ flex: 1, paddingHorizontal: 16, backgroundColor: palette.surface }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 }}>
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: palette.border, borderRadius: 8, paddingHorizontal: 12 }}>
        <MaterialCommunityIcons name="magnify" size={18} color={palette.onSurfaceMuted}/>
        <TextInput accessibilityLabel={manual ? "Search loaded stock entries" : "Search transactions"} placeholder={manual ? "Search loaded stock entries…" : "Search transactions…"} placeholderTextColor={palette.onSurfaceMuted} value={query} onChangeText={setQuery} style={{ flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 8, color: palette.onSurface, fontSize: 14 }}/>
      </View>
      {wide && <Button mode="outlined" icon="calendar-range" onPress={openFilters}>Date range</Button>}
      <IconButton icon="tune-variant" accessibilityLabel={`Filters${count ? ` (${count})` : ""}`} onPress={openFilters} style={{ margin: 0, borderRadius: 8, borderWidth: 1, borderColor: count ? palette.primary : palette.border }} iconColor={count ? palette.primary : palette.onSurface}/>
      <IconButton icon="refresh" accessibilityLabel="Refresh transactions" disabled={loading} onPress={refreshList} style={{ margin: 0 }}/>
    </View>
    <Text style={{ ...muted, paddingBottom: 8 }}>{rows.length} transactions{data?.has_more ? " loaded" : ""}{manual && (filters.query || count) ? " · Filters apply to loaded entries" : ""}</Text>
    {wide && <View style={{ flexDirection: "row", paddingVertical: 12, gap: 12 }}><Text style={{ ...muted, flex: 3 }}>Transaction</Text><Text style={{ ...muted, flex: 2 }}>Date / time</Text><Text style={{ ...muted, flex: 2 }}>{manual ? "Entry type" : transit ? "Source warehouse" : "Required by"}</Text><Text style={{ ...muted, flex: 2 }}>Status</Text></View>}
    <FlatList testID="stock-transactions-list" data={rows} keyExtractor={row => row.name} keyboardShouldPersistTaps="handled" onEndReached={loadMore} onEndReachedThreshold={0.3}
      renderItem={({ item: row }) => {
        const label = row.receipt_status || row.display_status || (row.docstatus === 1 || submitted ? "Submitted" : "Draft");
        const tone = row.workflow_enabled ? "workflow" : ["Received", "Transferred", "Ordered"].includes(label) ? "success" : ["Awaiting receipt", "Partially received", "Partially Ordered", "Partially Transferred"].includes(label) ? "warning" : getPosStatusPresentation({ status: label as PosInvoiceStatus }).tone;
        const badge = <Text style={{ ...createStatusStyles(palette)[tone], alignSelf: "flex-start", borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "600" }}>{label}</Text>;
        const date = <Text style={{ ...muted, fontVariant: ["tabular-nums"] }}>{dateLabel(row.posting_date || row.transaction_date)}{row.posting_time ? ` · ${row.posting_time.slice(0, 5)}` : ""}</Text>;
        const metadata = manual ? row.stock_entry_type : transit ? row.from_warehouse || "See items" : dateLabel(row.schedule_date);
        return <Pressable accessibilityRole="button" accessibilityLabel={`Open ${row.name}`} onPress={() => nav?.open(manual ? "entry" : transit ? "transit" : "request", row.name)}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16, borderBottomWidth: 1, borderColor: palette.borderSubtle, backgroundColor: pressed ? palette.surfaceContainer : palette.surface })}>
          {wide ? <><Text style={{ flex: 3, color: palette.primary, fontWeight: "600", fontSize: 14 }}>{row.name}</Text><View style={{ flex: 2 }}>{date}</View><Text style={{ flex: 2, color: palette.onSurface, fontSize: 14 }}>{metadata}</Text><View style={{ flex: 2 }}>{badge}</View></> :
            <View style={{ flex: 1, gap: 8 }}><Text style={{ color: palette.onSurface, fontWeight: "600", fontSize: 14 }}>{row.name}</Text>{(manual || transit) && <Text style={muted}>{metadata}</Text>}<View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}>{date}{badge}</View></View>}
          {!wide && <MaterialCommunityIcons name="chevron-right" size={18} color={palette.onSurfaceMuted}/>}
        </Pressable>;
      }}
      ListEmptyComponent={!loading && !error ? <Text style={{ ...muted, textAlign: "center", padding: 24 }}>No transactions match these filters.</Text> : null}
      ListFooterComponent={<View style={{ paddingVertical: 16 }}>{loading && <ActivityIndicator color={palette.primary}/>}
        {error && <><Text accessibilityRole="alert" style={{ color: palette.error }}>{error}</Text><Button onPress={refreshList}>Retry</Button></>}
      </View>}/>
    <Sheet visible={filtersOpen} title="Filters" maxWidth={400} onClose={() => setFiltersOpen(false)} footer={<View style={{ flexDirection: "row", gap: 8 }}><Button onPress={() => setDraft({ ...empty, query: filters.query })}>Clear</Button><Button mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary} style={{ flex: 1 }} disabled={!!(draft.from_date && draft.to_date && draft.from_date > draft.to_date)} onPress={() => { setFilters(draft); if (!manual) setStart(0); setFiltersOpen(false); }}>Apply</Button></View>}>
      <View style={{ gap: 16 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>{(["from_date", "to_date"] as const).map(key => <Button key={key} mode="outlined" icon="calendar" style={{ flex: 1 }} onPress={() => setDatePicker(key)}>{draft[key] ? dateLabel(draft[key]) : key === "from_date" ? "From date" : "To date"}</Button>)}</View>
        {transit && <><Text>Receipt status</Text>{[["", "All"], ["unreceived", "Not received"], ["partial", "Partially received"], ["received", "Received"]].map(([value, label]) => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: draft.progress === value }} onPress={() => setDraft(current => ({ ...current, progress: value }))} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}><MaterialCommunityIcons name={draft.progress === value ? "radiobox-marked" : "radiobox-blank"} size={22} color={draft.progress === value ? palette.primary : palette.onSurfaceMuted}/><Text>{label}</Text></Pressable>)}
          <OutlinedInput label="Transit warehouse" palette={palette} value={draft.transit_warehouse} onChangeText={value => setDraft(current => ({ ...current, transit_warehouse: value }))}/>
        </>}
        {manual && <Text style={muted}>Filters apply to loaded stock entries. More entries load as you scroll.</Text>}
      </View>
    </Sheet>
    {datePicker && <DateTimePicker mode="date" value={draft[datePicker] ? new Date(draft[datePicker] + "T12:00:00") : new Date()} onDismiss={() => setDatePicker(null)} onValueChange={(_event, date) => { if (date) setDraft(current => ({ ...current, [datePicker]: dateValue(date) })); setDatePicker(null); }}/>}
  </View>;
}
