import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { PosCacheStatus } from "@/features/pos/components/PosCacheStatus";
import { CheckoutQueue } from "@/features/pos/components/CheckoutQueue";
import { useToast } from "@/components/feedback/ToastProvider";
import { PosInvoiceFiltersSheet } from "@/features/pos/components/PosInvoiceFiltersSheet";
import { PosInvoiceListItem } from "@/features/pos/components/PosInvoiceListItem";
import { formatPosCurrency } from "@/features/pos/currency";
import { usePosBootstrap } from "@/features/pos/hooks/usePosBootstrap";
import { usePosHeldInvoices } from "@/features/pos/hooks/usePosHeldInvoices";
import { usePosInvoiceHistory } from "@/features/pos/hooks/usePosInvoiceHistory";
import {
  PosHeldInvoice,
  PosInvoiceHistoryFilters,
  PosInvoiceHistoryRow,
  PosInvoiceListRow,
} from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";

const initialFilters: PosInvoiceHistoryFilters = {
  currentShift: true,
  customer: "",
  documentType: "Invoice",
  fromDate: "",
  invoice: "",
  paymentMode: "",
  saleType: "",
  status: "",
  toDate: "",
};

function formatPostedAt(row: PosInvoiceHistoryRow) {
  const date = row.posting_date
    ? row.posting_date.slice(0, 10).split("-").reverse().join("/")
    : "-";
  const rawTime = row.posting_time?.split(/[T ]/).pop()?.split(".")[0];
  const [hour, minute] = rawTime?.split(":") ?? [];
  const time = hour && minute ? `${hour}:${minute}` : rawTime;
  return time ? `${date} · ${time}` : date;
}

function formatDateGroup(postedAt: string) {
  return postedAt.split(" · ")[0];
}

function toListRow(row: PosInvoiceHistoryRow): PosInvoiceListRow {
  return {
    cashier: row.vunapos_session_cashier,
    creditSale: Boolean(row.vunapos_credit_sale),
    currency: row.currency,
    customerId: row.customer,
    customerName: row.customer_name || row.customer || "No customer",
    doctype: row.doctype,
    dueDate: row.due_date,
    invoiceNumber: row.name,
    itemCount: row.total_qty,
    openingEntry: row.vunapos_opening_entry,
    outstandingAmount: row.outstanding_amount,
    payments: row.payments,
    paymentMode: row.payments.length
      ? row.payments.map((payment) => payment.mode_of_payment).join(" · ")
      : row.vunapos_credit_sale
        ? "No deposit"
        : "No payment rows",
    postedAt: formatPostedAt(row),
    status: row.status,
    total: row.rounded_total || row.grand_total,
    workflowEnabled: Boolean(row.workflow_enabled),
    workflowState: row.workflow_state,
  };
}

type DocumentTabProps = {
  active: boolean;
  label: string;
  onPress: () => void;
  onLayout?: (label: string, layout: { x: number; width: number }) => void;
};

function DocumentTab({ active, label, onPress, onLayout }: DocumentTabProps) {
  const palette = useSellingPalette();
  const styles = createStyles(palette);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onLayout={event => onLayout?.(label, event.nativeEvent.layout)}
      style={[styles.documentTab, active && styles.documentTabActive]}
    >
      <Text
        style={[
          styles.documentTabLabel,
          { color: active ? palette.primary : palette.onSurfaceMuted },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type SummaryCardProps = {
  label: string;
  value: string;
};

function SummaryCard({ label, value }: SummaryCardProps) {
  const { palette } = useAppearance();
  const styles = createStyles(palette);
  return (
    <View style={styles.summaryCard}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text numberOfLines={1} style={styles.summaryValue}>
        {value}
      </Text>
    </View>
  );
}

type HistorySummaryDialogProps = {
  documentLabel: "Invoices" | "Orders";
  onDismiss: () => void;
  summary: {
    credit_outstanding: number;
    credit_sales: number;
    gross_sales: number;
    invoice_count: number;
    outstanding: number;
    returns: number;
  };
  visible: boolean;
  formatCurrency: (amount: number) => string;
};

function HistorySummaryDialog({
  documentLabel,
  formatCurrency,
  onDismiss,
  summary,
  visible,
}: HistorySummaryDialogProps) {
  const { palette } = useAppearance();
  const styles = createStyles(palette);

  return (
    <Modal
      animationType="fade"
      onRequestClose={onDismiss}
      transparent
      visible={visible}
    >
      <View accessibilityViewIsModal style={styles.summaryDialogOverlay}>
        <Pressable
          accessibilityLabel="Dismiss sales summary"
          onPress={onDismiss}
          style={styles.summaryDialogScrim}
        />
        <View style={styles.summaryDialog}>
          <View style={styles.summaryDialogHeader}>
            <Text style={styles.summaryDialogTitle}>
              {documentLabel} summary
            </Text>
            <Pressable
              accessibilityLabel="Close sales summary"
              hitSlop={8}
              onPress={onDismiss}
              style={styles.summaryDialogCloseButton}
            >
              <Text style={styles.summaryDialogCloseLabel}>×</Text>
            </Pressable>
          </View>
          <View style={styles.summaryGrid}>
            <SummaryCard
              label={documentLabel}
              value={String(summary.invoice_count)}
            />
            <SummaryCard
              label="Gross sales"
              value={formatCurrency(summary.gross_sales)}
            />
            <SummaryCard
              label="Returns"
              value={formatCurrency(summary.returns)}
            />
            {documentLabel === "Invoices" ? (
              <SummaryCard
                label="Outstanding"
                value={formatCurrency(summary.outstanding)}
              />
            ) : null}
            <SummaryCard
              label="Credit sales"
              value={formatCurrency(summary.credit_sales)}
            />
            {documentLabel === "Invoices" ? (
              <SummaryCard
                label="Credit outstanding"
                value={formatCurrency(summary.credit_outstanding)}
              />
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export type SalesHistoryViewState = {
  tab: "history" | "held" | "queue";
  filters: PosInvoiceHistoryFilters;
  heldFilters: PosInvoiceHistoryFilters;
  search: string;
};
type PosInvoicesScreenProps = {
  initialViewState?: SalesHistoryViewState;
  onViewStateChange?: (state: SalesHistoryViewState) => void;
  initialTab?: "history" | "held";
  posProfile?: string;
  heldRefreshKey?: number;
  /** Retained for call-site compatibility; Home navigation is used instead. */
  onBackToPos?: () => void;
  onOpenInvoice: (invoice: { doctype?: string; name: string }) => void;
  onRestoreHeld?: (invoice: PosHeldInvoice) => Promise<void>;
  onCheckoutHeld?: (invoice: PosHeldInvoice) => Promise<void>;
};

export function PosInvoicesScreen({
  initialTab = "history",
  initialViewState,
  onViewStateChange,
  posProfile,
  heldRefreshKey = 0,
  onOpenInvoice,
  onRestoreHeld,
  onCheckoutHeld,
}: PosInvoicesScreenProps) {
  const { width } = useWindowDimensions();
  const palette = useSellingPalette();
  const toast = useToast();
  const { connectionStatus } = useNetworkStatus();
  const styles = createStyles(palette);
  const [activeTab, setActiveTab] = useState<"history" | "held" | "queue">(initialTab === "held" ? "held" : initialViewState?.tab ?? initialTab);
  const [filters, setFilters] =
    useState<PosInvoiceHistoryFilters>(initialViewState?.filters ?? initialFilters);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [draftFilters, setDraftFilters] =
    useState<PosInvoiceHistoryFilters>(initialFilters);
  const [heldFilters, setHeldFilters] = useState<PosInvoiceHistoryFilters>(initialViewState?.heldFilters ?? { ...initialFilters, currentShift: false });
  const [start, setStart] = useState(0);
  const [search, setSearch] = useState(initialViewState?.search ?? "");
  useEffect(() => {
    onViewStateChange?.({ tab: activeTab, filters, heldFilters, search });
  }, [activeTab, filters, heldFilters, onViewStateChange, search]);
  useEffect(() => {
    if (search === (filters.search || "")) return;
    const timer = setTimeout(() => {
      setFilters(current => ({ ...current, search }));
      setStart(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, filters.search]);

  const bootstrap = usePosBootstrap({
    manageFreshness: false,
  });
  const lockedOrderType =
    bootstrap.data?.pos_profile.allow_order_type_change === false
      ? bootstrap.data.pos_profile.default_order_type === "Sales Order"
        ? "Order"
        : "Invoice"
      : null;
  function allowedDocumentType(
    documentType: PosInvoiceHistoryFilters["documentType"],
  ) {
    if (lockedOrderType === "Invoice") return "Invoice";
    if (lockedOrderType === "Order") {
      return documentType === "Draft Order" ? "Draft Order" : "Order";
    }
    return documentType;
  }
  const historyFilters =
    filters.documentType === allowedDocumentType(filters.documentType)
      ? filters
      : { ...filters, documentType: allowedDocumentType(filters.documentType) };
  const visibleActiveTab =
    lockedOrderType === "Order" && activeTab === "held"
      ? "history"
      : activeTab;
  const history = usePosInvoiceHistory({
    enabled: visibleActiveTab === "history",
    filters: historyFilters,
    posProfile: bootstrap.data?.pos_profile.name,
    start,
    accumulate: true,
  });
  const held = usePosHeldInvoices({
    enabled: visibleActiveTab === "held",
    posProfile: bootstrap.data?.pos_profile.name,
    refreshKey: heldRefreshKey,
  });
  const currency = bootstrap.data?.pos_profile.currency ?? "KES";
  const currencyPrecision = bootstrap.data?.pos_profile.currency_precision ?? 2;
  const formatCurrency = (amount: number, amountCurrency = currency) =>
    formatPosCurrency(amount, amountCurrency, currencyPrecision);
  const invoiceRows = useMemo(
    () => history.data?.invoices.map(toListRow) ?? [],
    [history.data],
  );
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoringName, setRestoringName] = useState<string | null>(null);
  const isOffline = connectionStatus === "offline";
  const reloadHeld = held.reload;
  const reloadHistory = history.reload;
  const refreshActiveTab = useCallback(async () => {
    if (visibleActiveTab === "held") await reloadHeld();
    else if (start) setStart(0);
    else await reloadHistory();
  }, [reloadHeld, reloadHistory, start, visibleActiveTab]);

  function updateFilter<Key extends keyof PosInvoiceHistoryFilters>(
    field: Key,
    value: PosInvoiceHistoryFilters[Key],
  ) {
    setFilters((current) => {
      const next = {
        ...current,
        [field]: value,
        ...(field === "documentType" ? { status: "", paymentMode: "", saleType: "" } : {}),
      } as PosInvoiceHistoryFilters;
      return {
        ...next,
        documentType: allowedDocumentType(next.documentType),
      };
    });
    setStart(0);
  }

  function updateDraftFilter<Key extends keyof PosInvoiceHistoryFilters>(
    field: Key,
    value: PosInvoiceHistoryFilters[Key],
  ) {
    setDraftFilters((current) => {
      const next = { ...current, [field]: value } as PosInvoiceHistoryFilters;
      return {
        ...next,
        documentType: allowedDocumentType(next.documentType),
      };
    });
  }

  function openFilterSheet() {
    setDraftFilters(visibleActiveTab === "held" ? heldFilters : historyFilters);
    setFilterSheetVisible(true);
  }

  function applyFilters() {
    if (visibleActiveTab === "held") {
      setHeldFilters(draftFilters);
      setFilterSheetVisible(false);
      return;
    }
    setFilters({
      ...draftFilters,
      documentType: allowedDocumentType(draftFilters.documentType),
    });
    setStart(0);
    setFilterSheetVisible(false);
  }

  function clearFilters() {
    if (visibleActiveTab === "held") {
      setHeldFilters({ ...initialFilters, currentShift: false });
      setFilterSheetVisible(false);
      return;
    }
    const clearedFilters = {
      ...initialFilters,
      documentType: historyFilters.documentType,
    };
    setDraftFilters(clearedFilters);
    setFilters(clearedFilters);
    setStart(0);
    setFilterSheetVisible(false);
  }

  async function restoreHeld(invoice: PosHeldInvoice) {
    setRestoreError(null);
    setRestoringName(invoice.name);
    try {
      await onRestoreHeld?.(invoice);
    } catch (error) {
      setRestoreError(
        error instanceof Error
          ? error.message
          : "Could not restore this held invoice.",
      );
    } finally {
      setRestoringName(null);
    }
  }

  async function checkoutHeld(invoice: PosHeldInvoice) {
    if (!onCheckoutHeld) return;
    setRestoreError(null);
    setRestoringName(invoice.name);
    try {
      await onCheckoutHeld(invoice);
    } catch (error) {
      setRestoreError(
        error instanceof Error
          ? error.message
          : "Could not open this draft for checkout.",
      );
    } finally {
      setRestoringName(null);
    }
  }

  const historyError = bootstrap.error ?? history.error;
  const heldError = bootstrap.error ?? held.error ?? restoreError;
  useEffect(() => {
    const message = historyError || heldError;
    if (message) {
      toast.error(message, {
        title: "Could not load invoices",
        dedupeKey: `invoices-error:${message}`,
      });
    }
  }, [heldError, historyError, toast]);
  const activeFilterCount = visibleActiveTab === "held" ? [heldFilters.fromDate, heldFilters.toDate].filter(Boolean).length : [
    historyFilters.customer,
    historyFilters.fromDate,
    historyFilters.invoice,
    historyFilters.paymentMode,
    historyFilters.saleType,
    historyFilters.status,
    historyFilters.toDate,
    historyFilters.currentShift ? "currentShift" : "",
  ].filter(Boolean).length;
  const summaryDocumentLabel =
    historyFilters.documentType === "Invoice" ? "Invoices" : "Orders";
  const canViewSummary =
    historyFilters.documentType === "Invoice" ||
    historyFilters.documentType === "Order";
  const showInvoiceTabs = lockedOrderType !== "Order";
  const showOrderTabs = lockedOrderType !== "Invoice";
  const tabScroll = useRef<ScrollView>(null);
  const [tabOffset, setTabOffset] = useState(0);
  const [tabWidth, setTabWidth] = useState(0);
  const [tabContentWidth, setTabContentWidth] = useState(0);
  const [tabLayouts, setTabLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const recordTabLayout = useCallback((label: string, layout: { x: number; width: number }) => {
    setTabLayouts(current => current[label]?.x === layout.x && current[label]?.width === layout.width ? current : { ...current, [label]: { x: layout.x, width: layout.width } });
  }, []);
  const selectedTabLabel = visibleActiveTab === "queue" ? "Checkout Queue" : visibleActiveTab === "held" ? "Draft Invoices" : historyFilters.documentType === "Order" ? "Sales Orders" : historyFilters.documentType === "Draft Order" ? "Draft Orders" : "Sales Invoices";
  const [searchVisibility, setSearchVisibility] = useState({ tab: "", visible: true });
  const [searchHeight, setSearchHeight] = useState(52);
  const searchFocused = useRef(false);
  const lastListScroll = useRef({ tab: "", y: 0 });
  const trackListScroll = (event: { nativeEvent: { contentOffset: { y: number } } }) => {
    const y = Math.max(0, event.nativeEvent.contentOffset.y);
    const previous = lastListScroll.current.tab === selectedTabLabel ? lastListScroll.current.y : 0;
    if (Math.abs(y - previous) < 8 && y > 16) return;
    const visible = y < 64 || y < previous || searchFocused.current;
    lastListScroll.current = { tab: selectedTabLabel, y };
    setSearchVisibility(current => current.tab === selectedTabLabel && current.visible === visible ? current : { tab: selectedTabLabel, visible });
  };
  const showSearch = width >= 768 || filterSheetVisible || searchVisibility.tab !== selectedTabLabel || searchVisibility.visible;
  useEffect(() => {
    const layout = tabLayouts[selectedTabLabel];
    if (!layout || !tabWidth || !tabContentWidth) return;
    tabScroll.current?.scrollTo({ x: Math.max(0, Math.min(tabContentWidth - tabWidth, layout.x + (layout.width - tabWidth) / 2)), animated: false });
  }, [selectedTabLabel, tabContentWidth, tabLayouts, tabWidth]);

  const tabs = (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
    <Pressable accessibilityLabel="Scroll tabs left" disabled={tabOffset <= 1} onPress={() => tabScroll.current?.scrollTo({ x: Math.max(0, tabOffset - tabWidth * 0.7), animated: true })} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: tabOffset <= 1 ? 0.3 : 1 }}><MaterialCommunityIcons name="chevron-left" size={20} color={palette.onSurface}/></Pressable>
    <ScrollView
      ref={tabScroll}
      onLayout={event => setTabWidth(event.nativeEvent.layout.width)}
      onContentSizeChange={width => setTabContentWidth(width)}
      onScroll={event => setTabOffset(event.nativeEvent.contentOffset.x)}
      scrollEventThrottle={32}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.documentTabsScroll, { flexGrow: 1, flexShrink: 1, flexBasis: 0 }]}
      testID="sales-document-tabs"
    >
      <View accessibilityRole="tablist" style={styles.documentTabs}>
        {showInvoiceTabs ? <>
          <DocumentTab onLayout={recordTabLayout} active={visibleActiveTab === "history" && historyFilters.documentType === "Invoice"} label="Sales Invoices" onPress={() => { setActiveTab("history"); updateFilter("documentType", "Invoice"); }}/>
          {onRestoreHeld ? <DocumentTab onLayout={recordTabLayout} active={visibleActiveTab === "held"} label="Draft Invoices" onPress={() => setActiveTab("held")}/> : null}
        </> : null}
        {showOrderTabs ? <>
          <DocumentTab onLayout={recordTabLayout} active={visibleActiveTab === "history" && historyFilters.documentType === "Order"} label="Sales Orders" onPress={() => { setActiveTab("history"); updateFilter("documentType", "Order"); }}/>
          <DocumentTab onLayout={recordTabLayout} active={visibleActiveTab === "history" && historyFilters.documentType === "Draft Order"} label="Draft Orders" onPress={() => { setActiveTab("history"); updateFilter("documentType", "Draft Order"); }}/>
        </> : null}
        <DocumentTab onLayout={recordTabLayout} active={visibleActiveTab === "queue"} label="Checkout Queue" onPress={() => setActiveTab("queue")} />
      </View>
    </ScrollView>
    <Pressable accessibilityLabel="Scroll tabs right" disabled={tabOffset + tabWidth >= tabContentWidth - 1} onPress={() => tabScroll.current?.scrollTo({ x: Math.min(tabContentWidth - tabWidth, tabOffset + tabWidth * 0.7), animated: true })} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: tabOffset + tabWidth >= tabContentWidth - 1 ? 0.3 : 1 }}><MaterialCommunityIcons name="chevron-right" size={20} color={palette.onSurface}/></Pressable>
    </View>
  );

  const searchControls = <View testID="sales-search-controls"
    onLayout={event => { if (event.nativeEvent.layout.height > 0) setSearchHeight(event.nativeEvent.layout.height); }}
    style={[styles.filterActionRow, { position: "absolute", top: 0, left: 0, right: 0, zIndex: 2, backgroundColor: palette.surface, paddingHorizontal: spacing.md, paddingBottom: spacing.xs, display: showSearch ? "flex" : "none" }]}>
    <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing.xs, borderWidth: 1, borderColor: palette.border, borderRadius: radii.sm, paddingHorizontal: spacing.sm }}>
      <MaterialCommunityIcons name="magnify" size={18} color={palette.onSurfaceMuted}/>
      <TextInput accessibilityLabel="Search transactions" placeholder={visibleActiveTab === "held" || historyFilters.documentType === "Invoice" ? "Invoice or customer…" : "Order or customer…"} placeholderTextColor={palette.onSurfaceMuted} value={search} onChangeText={setSearch}
        onFocus={() => { searchFocused.current = true; }} onBlur={() => { searchFocused.current = false; }}
        style={{ flex: 1, minWidth: 0, minHeight: 44, color: palette.onSurface, fontSize: 14 }} returnKeyType="search"/>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Open invoice filters" accessibilityHint={activeFilterCount + " active filters"} onPress={openFilterSheet} style={[styles.filtersButton, { minHeight: 44, flexDirection: "row", gap: spacing.xs }]}><MaterialCommunityIcons name="tune-variant" size={18} color={palette.onSurface}/>{activeFilterCount ? <Text style={{color: palette.primary, fontSize:12}}>{activeFilterCount}</Text> : null}</Pressable>
  </View>;

  if (visibleActiveTab === "queue") {
    return <View style={{flex:1,padding:spacing.md}}>
      {tabs}
      <CheckoutQueue profile={posProfile ?? bootstrap.data?.pos_profile.name} currency={currency} precision={currencyPrecision}/>
    </View>;
  }

  if (visibleActiveTab === "held") {
    const heldError = bootstrap.error ?? held.error ?? restoreError;
    const filteredHeld = (held.data ?? []).filter(item => {
      const date = (item.modified || "").slice(0, 10);
      return [item.name, item.customer, item.customer_name].some(value => (value || "").toLowerCase().includes(search.trim().toLowerCase())) && (!heldFilters.fromDate || date >= heldFilters.fromDate) && (!heldFilters.toDate || date <= heldFilters.toDate);
    });
    return (
      <View style={{ flex: 1, backgroundColor: palette.surface }}>
      <View style={{ paddingHorizontal: spacing.md }}>{tabs}</View>
      <View style={{ flex: 1 }}>
      {searchControls}
      <FlatList
        testID="sales-drafts-list"
        onScroll={trackListScroll}
        scrollEventThrottle={32}
        contentContainerStyle={[styles.content, { paddingTop: searchHeight + spacing.xs }]}
        data={filteredHeld}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        keyExtractor={(invoice) => `${invoice.doctype}-${invoice.name}`}
        ListEmptyComponent={
          bootstrap.isLoading || held.isLoading ? (
            <Text style={styles.emptyState}>
              {bootstrap.isLoading
                ? "Loading POS workspace…"
                : "Loading held invoices…"}
            </Text>
          ) : heldError ? null : (
            <Text style={styles.emptyState}>
              No draft invoices are currently held.
            </Text>
          )
        }
        ListFooterComponent={
          <PosCacheStatus
            isOffline={isOffline}
            isRefreshing={held.isRefreshing}
            isStale={held.isStale}
            lastUpdated={held.lastUpdated}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            {width >= 768 ? <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>
                Sales history
              </Text>

            </View> : null}

            <View style={styles.heldSummaryRow}>
              <Text style={styles.filterSummary}>
                {filteredHeld.length
                  ? `${filteredHeld.length} drafts`
                  : "No held invoices"}
              </Text>
              <Pressable
                accessibilityLabel="Refresh held invoices"
                disabled={Boolean(held.isLoading || held.isRefreshing)}
                onPress={() => void held.reload()}
                style={[
                  styles.filtersButton,
                  (held.isLoading || held.isRefreshing) &&
                    styles.paginationButtonDisabled,
                ]}
              >
                <Text style={styles.filtersButtonLabel}>
                  {held.isLoading || held.isRefreshing
                    ? "Refreshing…"
                    : "Refresh"}
                </Text>
              </Pressable>
            </View>
            {heldError ? (
              <View style={styles.errorNotice}>
                <Text style={styles.errorText}>{heldError}</Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <View>
            {index === 0 || item.modified?.slice(0, 10) !== filteredHeld[index - 1].modified?.slice(0, 10) ? <Text style={{ marginTop: index ? spacing.md : 0, marginBottom: spacing.xs, borderRadius: radii.sm, backgroundColor: palette.surfaceContainer, color: palette.onSurfaceMuted, padding: spacing.sm, fontSize: 12 }}>{(item.modified || "").slice(0, 10).split("-").reverse().join("/")}</Text> : null}
            <PosInvoiceListItem compactInvoice currencyPrecision={currencyPrecision}
              invoice={{ invoiceNumber: item.name, doctype: item.doctype, customerName: item.customer_name || item.customer || "No customer",
                postedAt: (item.modified || "").slice(0, 10).split("-").reverse().join("/") + " · " + ((item.modified || "").split(" ")[1] || "").slice(0, 5),
                total: Number(item.total ?? item.rounded_total ?? item.grand_total ?? 0), currency: item.currency || currency,
                status: "Draft", creditSale: false, itemCount: 0, outstandingAmount: 0, payments: [], paymentMode: "" }}
              onPress={() => onOpenInvoice({ doctype: item.doctype, name: item.name })}
              actions={<View style={styles.draftActions}>
                <Pressable
                  accessibilityLabel={`Edit ${item.name}`}
                  disabled={Boolean(restoringName)}
                  onPress={(event) => {
                    event.stopPropagation();
                    void restoreHeld(item);
                  }}
                  style={({ pressed }) => [
                    styles.restoreButton,
                    pressed && styles.restoreButtonPressed,
                    restoringName && styles.paginationButtonDisabled,
                  ]}
                >
                  {width < 768 && restoringName !== item.name ? <MaterialCommunityIcons name="pencil-outline" size={18} color={palette.onSurface}/> : <Text style={styles.restoreButtonLabel}>
                    {restoringName === item.name ? "Opening…" : "Edit"}
                  </Text>}
                </Pressable>
                {onCheckoutHeld ? (
                  <Pressable
                    accessibilityLabel={`Checkout ${item.name}`}
                    disabled={Boolean(restoringName)}
                    onPress={(event) => {
                      event.stopPropagation();
                      void checkoutHeld(item);
                    }}
                    style={styles.checkoutDraftButton}
                  >
                    {width < 768 ? <MaterialCommunityIcons name="cart-outline" size={18} color={palette.primary}/> : <Text style={styles.checkoutDraftButtonLabel}>Checkout</Text>}
                  </Pressable>
                ) : null}
              </View>}/>
          </View>
        )}
        refreshControl={
          <RefreshControl
            colors={[palette.primary]}
            onRefresh={() => void refreshActiveTab()}
            refreshing={Boolean(held.isRefreshing)}
            tintColor={palette.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      />
      </View>
      <PosInvoiceFiltersSheet draftInvoices filters={draftFilters} documentType="Invoice"
        onApply={applyFilters} onChange={updateDraftFilter} onClear={clearFilters}
        onDismiss={() => setFilterSheetVisible(false)} paymentModes={[]} visible={filterSheetVisible}/>
      </View>
    );
  }

  return (
    <View style={[styles.historyPage, { backgroundColor: palette.surface }]}>
      <View style={{ paddingHorizontal: spacing.md }}>{tabs}</View>
      <View style={{ flex: 1 }}>
      {searchControls}
      <FlatList
        onScroll={trackListScroll}
        scrollEventThrottle={32}
        contentContainerStyle={[styles.content, styles.historyContent, { paddingTop: searchHeight + spacing.xs }]}
        data={invoiceRows}
        testID="sales-history-list"
        onEndReachedThreshold={0.25}
        onEndReached={() => {
          if (history.data?.has_more && !history.isLoading && !history.isRefreshing && !history.error && !isOffline && (history.loadedStart ?? 0) === start) {
            setStart(current => current === start ? current + 25 : current);
          }
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        keyExtractor={(invoice) => invoice.invoiceNumber}
        ListEmptyComponent={
          bootstrap.isLoading || history.isLoading ? (
            <Text style={styles.emptyState}>
              {bootstrap.isLoading
                ? "Loading POS workspace…"
                : "Loading invoice history…"}
            </Text>
          ) : historyError ? null : (
            <Text style={styles.emptyState}>
              No {historyFilters.documentType === "Invoice" ? "invoices" : "orders"}{" "}
              match these filters.
            </Text>
          )
        }
        ListFooterComponent={
          history.data ? (
            <View style={styles.historyFooter}>
              <PosCacheStatus
                isOffline={isOffline}
                isRefreshing={history.isRefreshing}
                isStale={history.isStale}
                lastUpdated={history.lastUpdated}
              />
              {history.isLoading ? <Text style={styles.filterSummary}>Loading more…</Text> : null}
              {history.error ? <Pressable accessibilityRole="button" onPress={() => void history.reload()} style={styles.filtersButton}><Text style={styles.filtersButtonLabel}>Retry</Text></Pressable> : null}
            </View>
          ) : null
        }
        ListHeaderComponent={
          <View style={styles.header}>
            {width >= 768 ? <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>
                Sales history
              </Text>
              {historyFilters.documentType !== "Invoice" ? <Text style={styles.subtitle}>
                {historyFilters.documentType === "Draft Order"
                  ? "Review Sales Orders awaiting workflow approval."
                  : "Review completed sales from this POS workspace."}
              </Text> : null}
            </View> : null}
            {history.data ? <View style={styles.filterActionRow}>
              <Text style={styles.filterSummary}>{history.data.summary.invoice_count} {summaryDocumentLabel.toLowerCase()}</Text>
              {canViewSummary ? <Pressable accessibilityLabel="View sales summary" onPress={() => setSummaryVisible(true)} style={{ flexDirection: "row", gap: spacing.xs, alignItems: "center", minHeight: 44, maxWidth: "70%" }}><Text style={{ color: palette.onSurface, fontFamily: typography.fontFamily.medium, fontVariant: ["tabular-nums"], flexShrink: 1 }}>{formatCurrency(history.data.summary.gross_sales)}</Text><MaterialCommunityIcons name="chevron-down" size={16} color={palette.onSurfaceMuted}/></Pressable> : null}
            </View> : null}

            {historyError ? (
              <View style={styles.errorNotice}>
                <Text style={styles.errorText}>{historyError}</Text>
              </View>
            ) : null}
            {history.isRefreshing && history.data ? (
              <Text style={styles.refreshingText}>
                Refreshing invoice history…
              </Text>
            ) : null}

          </View>
        }
        renderItem={({ item, index }) => (
          <>
          {index === 0 || formatDateGroup(item.postedAt) !== formatDateGroup(invoiceRows[index - 1].postedAt) ? <Text style={{ marginTop: index ? spacing.md : 0, marginBottom: spacing.xs, backgroundColor: palette.surfaceContainer, color: palette.onSurfaceMuted, borderRadius: radii.sm, padding: spacing.sm, fontSize: 12 }}>{formatDateGroup(item.postedAt)}</Text> : null}
          <PosInvoiceListItem compactInvoice
            compactSalesOrder={
              historyFilters.documentType === "Order" ||
              historyFilters.documentType === "Draft Order"
            }
            currencyPrecision={currencyPrecision}
            invoice={item}
            onPress={() =>
              onOpenInvoice({ doctype: item.doctype, name: item.invoiceNumber })
            }
          />
          </>
        )}
        refreshControl={
          <RefreshControl
            colors={[palette.primary]}
            onRefresh={() => void refreshActiveTab()}
            refreshing={Boolean(history.isRefreshing)}
            tintColor={palette.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      />
      </View>
      <PosInvoiceFiltersSheet
        documentType={historyFilters.documentType}
        filters={draftFilters}
        onApply={applyFilters}
        onChange={updateDraftFilter}
        onClear={clearFilters}
        onDismiss={() => setFilterSheetVisible(false)}
        paymentModes={
          bootstrap.data?.payment_modes.map(
            (payment) => payment.mode_of_payment,
          ) ?? []
        }
        visible={filterSheetVisible}
      />
      {history.data && canViewSummary ? (
        <HistorySummaryDialog
          documentLabel={summaryDocumentLabel}
          formatCurrency={formatCurrency}
          onDismiss={() => setSummaryVisible(false)}
          summary={history.data.summary}
          visible={summaryVisible}
        />
      ) : null}
    </View>
  );
}

function createStyles(palette: AppPalette) {
  return StyleSheet.create({
    content: {
      padding: spacing.md,
      paddingBottom: spacing.xxl,
    },
    documentTabs: {
      borderBottomColor: palette.border,
      borderBottomWidth: 1,
      flexDirection: "row",
    },
    documentTabsScroll: { flexGrow: 0 },
    emptyState: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.body,
      paddingTop: spacing.xxl,
      textAlign: "center",
    },
    errorNotice: {
      backgroundColor: palette.errorSurface,
      borderColor: palette.error,
      borderRadius: radii.md,
      borderWidth: 1,
      padding: spacing.sm,
    },
    errorText: {
      color: palette.error,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
      lineHeight: typography.lineHeight.body,
    },
    historyContent: { paddingBottom: spacing.xxxl * 2 },
    historyPage: { flex: 1 },
    documentTab: {
      borderBottomColor: "transparent",
      borderBottomWidth: 2,
      flexShrink: 0,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
    },
    documentTabActive: {
      borderBottomColor: palette.primary,
    },
    documentTabLabel: {
      fontFamily: typography.fontFamily.medium,
      fontSize: typography.size.small,
    },
    filterActionRow: {
      alignItems: "center",
      flexDirection: "row",
      gap: spacing.sm,
    },
    filterSummary: {
      color: palette.onSurfaceMuted,
      flex: 1,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
    },
    filtersButton: {
      alignItems: "center",
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      justifyContent: "center",
      minHeight: 38,
      paddingHorizontal: spacing.md,
    },
    filtersButtonLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
    },
    header: {
      gap: spacing.md,
      paddingBottom: spacing.lg,
    },
    heldInvoiceAside: {
      alignItems: "flex-end",
      gap: spacing.sm,
    },
    draftActions: {
      flexDirection: "row",
      gap: spacing.xs,
      justifyContent: "flex-end",
    },
    checkoutDraftButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.navSelected,
      borderRadius: radii.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    checkoutDraftButtonLabel: {
      color: palette.primary,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.tiny,
    },
    heldInvoiceCard: {
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flexDirection: "row",
      gap: spacing.sm,
      justifyContent: "space-between",
      padding: spacing.md,
    },
    heldInvoiceCustomer: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
    },
    heldInvoiceMain: { flex: 1, gap: 3 },
    heldInvoiceModified: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.tiny,
    },
    heldInvoiceName: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
    },
    heldInvoiceTotal: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
    },
    heldSummaryRow: {
      alignItems: "center",
      flexDirection: "row",
      gap: spacing.sm,
    },
    heading: {
      gap: 4,
    },
    historyFooter: {
      gap: spacing.sm,
      paddingTop: spacing.md,
    },
    pagination: {
      alignSelf: "flex-end",
      flexDirection: "row",
      gap: spacing.xs,
    },
    paginationButton: {
      backgroundColor: palette.surface,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      minHeight: 36,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    paginationButtonDisabled: {
      opacity: 0.4,
    },
    paginationLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.tiny,
    },
    refreshingText: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.tiny,
    },
    restoreButton: {
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderWidth: 1,
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radii.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    restoreButtonPressed: {
      backgroundColor: palette.surfaceContainerHigh,
    },
    restoreButtonLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.tiny,
    },
    separator: {
      height: spacing.sm,
    },
    subtitle: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
      lineHeight: typography.lineHeight.body,
    },
    summaryCard: {
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flexBasis: "48%",
      flexGrow: 1,
      gap: 2,
      padding: spacing.sm,
    },
    summaryDialog: {
      backgroundColor: palette.surface,
      borderColor: palette.border,
      borderRadius: radii.lg,
      borderWidth: 1,
      gap: spacing.md,
      marginHorizontal: spacing.lg,
      padding: spacing.md,
    },
    summaryActionRow: {
      alignItems: "center",
      flex: 1,
      flexDirection: "row",
      gap: spacing.sm,
    },
    summaryDialogCloseButton: {
      alignItems: "center",
      height: 32,
      justifyContent: "center",
      width: 32,
    },
    summaryDialogCloseLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.regular,
      fontSize: 24,
      lineHeight: 28,
    },
    summaryDialogHeader: {
      alignItems: "center",
      flexDirection: "row",
      justifyContent: "space-between",
    },
    summaryDialogOverlay: {
      alignItems: "center",
      flex: 1,
      justifyContent: "center",
    },
    summaryDialogScrim: {
      backgroundColor: "rgba(0, 0, 0, 0.45)",
      ...StyleSheet.absoluteFill,
    },
    summaryDialogTitle: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.body,
    },
    summaryLink: {
      paddingVertical: spacing.xs,
    },
    summaryLinkLabel: {
      color: palette.primary,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
    },
    summaryGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.sm,
    },
    summaryLabel: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.tiny,
    },
    summaryValue: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.body,
    },
    title: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: 16,
      lineHeight: typography.lineHeight.body,
    },
  });
}
