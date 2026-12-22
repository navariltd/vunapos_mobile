import { MobileField } from "@/components/forms/MobileField";
import DateTimePicker from "@react-native-community/datetimepicker";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { Text, TextInput as OutlinedTextInput } from "react-native-paper";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { formatPosCurrency } from "@/features/pos/currency";
import { useToast } from "@/components/feedback/ToastProvider";
import { PosCacheStatus } from "@/features/pos/components/PosCacheStatus";
import { PosCustomerComboBox } from "@/features/pos/components/PosCustomerComboBox";
import type { PosCustomerComboBoxHandle } from "@/features/pos/components/PosCustomerComboBox";
import { usePosCustomerDetails } from "@/features/pos/hooks/usePosCustomerDetails";
import { PosInvoiceDetailsScreen } from "./PosInvoiceDetailsScreen";
import { usePosPaymentHistory } from "@/features/pos/hooks/usePosPaymentHistory";
import { usePosPaymentReconciliationAllocation } from "@/features/pos/hooks/usePosPaymentReconciliationAllocation";
import { usePosPaymentReconciliationCandidates } from "@/features/pos/hooks/usePosPaymentReconciliationCandidates";
import { usePosPaymentReconciliation } from "@/features/pos/hooks/usePosPaymentReconciliation";
import { useReceiveCustomerPayment } from "@/features/pos/hooks/useReceiveInvoicePayment";
import { useGatewayPayment } from "@/features/pos/hooks/useGatewayPayment";
import { useGatewayPaymentRealtime } from "@/features/pos/hooks/useGatewayPaymentRealtime";
import {
  PosC2BGatewayPayment,
  PosCustomerSearchResult,
  PosGatewayPaymentLink,
  PosPaymentHistoryRow,
  PosPaymentMode,
  PosPaymentReconciliationAllocation,
  PosPaymentReconciliationCandidate,
  PosSaleCustomer,
} from "@/features/pos/types";
import {
  parsePaymentAmount,
  totalToMinorUnits,
} from "@/features/pos/paymentAllocation";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { GatewayDialogFrame } from "@/features/pos/components/GatewayDialogFrame";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { radii, spacing, typography } from "@/theme/tokens";

type PaymentWorkspaceTab = "receive" | "reconcile" | "history";

type PosPaymentsScreenProps = {
  allowHistory: boolean;
  allowInvoiceDetails?: boolean;
  allowReconciliation: boolean;
  allowReceive: boolean;
  currency: string;
  currencyPrecision: number;
  initialReceiveCustomer?: PosSaleCustomer;
  initialReceiveInvoice?: string;
  /** Retained for call-site compatibility; Home navigation is used instead. */
  onBackToPos?: () => void;
  paymentModes: PosPaymentMode[];
  posProfile?: string;
};

const tabDefinitions: { label: string; value: PaymentWorkspaceTab }[] = [
  { label: "Receive", value: "receive" },
  { label: "Reconcile", value: "reconcile" },
  { label: "History", value: "history" },
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function dateFromInput(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

function dateInputValue(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(value: string) {
  return value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
}

function createGatewayIdempotencyKey(modeOfPayment: string) {
  return `mobile-gateway-${modeOfPayment}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * The native home for customer payment work. Individual workflows are added
 * here incrementally so their feature gates match the SPA from the outset.
 */
export function PosPaymentsScreen({
  allowHistory,
  allowInvoiceDetails = false,
  allowReconciliation,
  allowReceive,
  currency,
  currencyPrecision,
  initialReceiveCustomer,
  initialReceiveInvoice,
  paymentModes,
  posProfile,
}: PosPaymentsScreenProps) {
  const palette = useSellingPalette();
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const reviewScrollPending = useRef(false);
  const { width } = useWindowDimensions();
  const availableTabs = useMemo(
    () =>
      tabDefinitions.filter(({ value }) =>
        value === "receive"
          ? allowReceive
          : value === "reconcile"
            ? allowReconciliation
            : allowHistory,
      ),
    [allowHistory, allowReconciliation, allowReceive],
  );
  const [selectedTab, setSelectedTab] = useState<PaymentWorkspaceTab>(
    availableTabs[0]?.value ?? "receive",
  );
  const paymentHistoryRefresh = useRef<(() => void | Promise<void>) | null>(
    null,
  );
  const customerComboRef = useRef<PosCustomerComboBoxHandle>(null);
  const [isHistoryRefreshing, setIsHistoryRefreshing] = useState(false);

  const activeTab = availableTabs.some(({ value }) => value === selectedTab)
    ? selectedTab
    : (availableTabs[0]?.value ?? "receive");
  const refreshPaymentHistory = useCallback(async () => {
    if (!paymentHistoryRefresh.current) return;
    setIsHistoryRefreshing(true);
    try {
      await paymentHistoryRefresh.current();
    } finally {
      setIsHistoryRefreshing(false);
    }
  }, []);

  if (!availableTabs.length) {
    return (
      <View
        accessibilityRole="alert"
        style={[styles.emptyState, { backgroundColor: palette.background }]}
      >
        <Text style={[styles.title, { color: palette.onSurface }]}>
          Payments disabled
        </Text>
        <Text style={[styles.description, { color: palette.onSurfaceMuted }]}>
          All customer payment operations are disabled for this POS Profile.
        </Text>
      </View>
    );
  }

  return (
    <View onTouchStart={() => customerComboRef.current?.dismiss()} style={{ flex: 1, backgroundColor: palette.background }}>
      <View testID="payments-fixed-tabs" style={{ paddingHorizontal: width < 768 ? spacing.sm : spacing.md }}>
      {width >= 768 && <View style={styles.headerRow}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.onSurface }]}>
            Payments
          </Text>
        </View>
      </View>}

      <View
        accessibilityRole="tablist"
        style={[styles.tabs, { borderBottomColor: palette.border }]}
      >
        {availableTabs.map(({ label, value }) => {
          const active = value === activeTab;
          return (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              key={value}
              onPress={() => setSelectedTab(value)}
              style={[
                styles.tab,
                width < 768 && { flex: 1, alignItems: "center", minWidth: 0 },
                active && { borderBottomColor: palette.primary },
              ]}
            >
              <Text
                style={[
                  styles.tabLabel,
                  { color: active ? palette.primary : palette.onSurfaceMuted },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      </View>
    <KeyboardAwareFormScroll
      ref={scrollRef}
      contentContainerStyle={[styles.content, width < 768 && { paddingHorizontal: spacing.sm }]}
      onContentSizeChange={() => {
        if (reviewScrollPending.current) {
          reviewScrollPending.current = false;
          scrollRef.current?.scrollToEnd({ animated: true });
        }
      }}
      refreshControl={
        activeTab === "history" ? (
          <RefreshControl
            colors={[palette.primary]}
            enabled
            onRefresh={() => void refreshPaymentHistory()}
            refreshing={isHistoryRefreshing}
            tintColor={palette.primary}
          />
        ) : undefined
      }
      testID="payments-scroll-content"
      style={{ flex: 1, backgroundColor: palette.background }}
    >

      {allowReceive && (
        <View style={activeTab !== "receive" ? { display: "none" } : undefined}>
          <ReceivePaymentContext
            currency={currency}
            currencyPrecision={currencyPrecision}
            initialCustomer={initialReceiveCustomer}
            initialInvoice={initialReceiveInvoice}
            paymentModes={paymentModes}
            posProfile={posProfile}
            customerComboRef={customerComboRef}
          />
        </View>
      )}
      {activeTab === "reconcile" ? (
        <ReconcilePaymentContext
          onReviewReady={() => { reviewScrollPending.current = true; }}
          key={posProfile}
          currency={currency}
          currencyPrecision={currencyPrecision}
          posProfile={posProfile}
          customerComboRef={customerComboRef}
        />
      ) : activeTab === "history" ? (
        <PaymentHistoryContext
          allowInvoiceDetails={allowInvoiceDetails}
          currency={currency}
          currencyPrecision={currencyPrecision}
          paymentModes={paymentModes}
          posProfile={posProfile}
          onRefreshReady={(refresh) => {
            paymentHistoryRefresh.current = refresh;
          }}
        />
      ) : null}
    </KeyboardAwareFormScroll>
    </View>
  );
}

function PaymentHistoryContext({
  allowInvoiceDetails,
  currency,
  currencyPrecision,
  paymentModes,
  posProfile,
  onRefreshReady,
}: {
  currency: string;
  currencyPrecision: number;
  paymentModes: PosPaymentMode[];
  posProfile?: string;
  onRefreshReady: (refresh: () => void | Promise<void>) => void;
  allowInvoiceDetails: boolean;
}) {
  const { connectionStatus } = useNetworkStatus();
  const palette = useSellingPalette();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [customer, setCustomer] = useState("");
  const [draftCustomer, setDraftCustomer] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [modeOfPayment, setModeOfPayment] = useState("");
  const [reference, setReference] = useState("");
  const [status, setStatus] = useState<"Cancelled" | "Submitted" | "">("");
  const [cashier, setCashier] = useState("");
  const [activeDatePicker, setActiveDatePicker] = useState<
    "from" | "to" | null
  >(null);
  const [activePicker, setActivePicker] = useState<"mode" | "status" | null>(
    null,
  );
  const [applied, setApplied] = useState({ cashier: "", fromDate: "", modeOfPayment: "", reference: "", status: "" as "Cancelled" | "Submitted" | "", toDate: "" });
  const openFilters = () => { setDraftCustomer(customer); setCashier(applied.cashier); setFromDate(applied.fromDate); setToDate(applied.toDate); setModeOfPayment(applied.modeOfPayment); setReference(applied.reference); setStatus(applied.status); setFiltersOpen(true); };
  const hasInvalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);
  const history = usePosPaymentHistory(
    posProfile,
    { ...applied, customer },
    true,
  );
  const isOffline = connectionStatus === "offline";
  const hasHistoryRecords = Boolean(history.data?.payments.length);
  const toast = useToast();

  useEffect(() => {
    if (history.error) {
      toast.error(history.error, {
        title: "Could not load payment history",
        dedupeKey: `payment-history-error:${history.error}`,
      });
    }
  }, [history.error, toast]);

  useEffect(() => {
    onRefreshReady(history.reload);
  }, [history.reload, onRefreshReady]);

  function selectDate(date: Date) {
    if (activeDatePicker === "from") setFromDate(dateInputValue(date));
    if (activeDatePicker === "to") setToDate(dateInputValue(date));
    setActiveDatePicker(null);
  }

  function clearFilters() {
    setDraftCustomer("");
    setActiveDatePicker(null);
    setActivePicker(null);
    setCashier("");
    setFromDate("");
    setModeOfPayment("");
    setReference("");
    setStatus("");
    setToDate("");
  }

  return (
    <View
      style={[
        styles.receiveCard,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <TextInput
            accessibilityLabel="Filter payment history by customer ID"
            editable
            onChangeText={setCustomer}
            placeholder="Customer ID"
            placeholderTextColor={palette.onSurfaceMuted}
            style={[
              styles.input,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                color: palette.onSurface,
              },
            ]}
            value={customer}
          />
        </View>
        <Pressable
          accessibilityLabel="Payment history filters"
          accessibilityRole="button"
          onPress={openFilters}
          style={{
            minHeight: 44,
            minWidth: 44,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 1,
            borderColor: palette.border,
            borderRadius: radii.md,
          }}
        >
          <MaterialCommunityIcons
            name="tune"
            size={20}
            color={palette.onSurface}
          />
        </Pressable>
      </View>
      <Sheet
        visible={filtersOpen}
        title="Filters"
        onClose={() => setFiltersOpen(false)}
        footer={
          <Pressable
            accessibilityRole="button"
            disabled={hasInvalidDateRange}
            onPress={() => { setApplied({ cashier, fromDate, modeOfPayment, reference, status, toDate }); setCustomer(draftCustomer); setFiltersOpen(false); }}
            style={[
              styles.submitButton,
              { backgroundColor: palette.primary, flex: 1 },
            ]}
          >
            <Text style={{ color: palette.onPrimary }}>Apply</Text>
          </Pressable>
        }
      >
        <View
          style={[
            styles.historyFilters,
            {
              backgroundColor: palette.surfaceContainer,
              borderColor: palette.border,
            },
          ]}
        >
          <View style={styles.historyDateFilters}>
            <Pressable
              accessibilityLabel="Choose payment history from date"
              accessibilityRole="button"
              onPress={() => setActiveDatePicker("from")}
              style={[
                styles.historyDateButton,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <MaterialCommunityIcons
                color={palette.onSurfaceMuted}
                name="calendar-month-outline"
                size={18}
              />
              <Text
                style={[
                  styles.historyDateButtonLabel,
                  { color: palette.onSurface },
                ]}
              >
                {fromDate ? formatDate(fromDate) : "From date"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Choose payment history to date"
              accessibilityRole="button"
              onPress={() => setActiveDatePicker("to")}
              style={[
                styles.historyDateButton,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <MaterialCommunityIcons
                color={palette.onSurfaceMuted}
                name="calendar-month-outline"
                size={18}
              />
              <Text
                style={[
                  styles.historyDateButtonLabel,
                  { color: palette.onSurface },
                ]}
              >
                {toDate ? formatDate(toDate) : "To date"}
              </Text>
            </Pressable>
          </View>
          <View style={styles.historyDateFilters}>
            <Pressable
              accessibilityLabel="Choose payment history mode"
              accessibilityRole="button"
              onPress={() => setActivePicker("mode")}
              style={[
                styles.historyDateButton,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.historyDateButtonLabel,
                  { color: palette.onSurface },
                ]}
              >
                {modeOfPayment || "All payment modes"}
              </Text>
              <MaterialCommunityIcons
                color={palette.onSurfaceMuted}
                name="chevron-down"
                size={20}
              />
            </Pressable>
            <Pressable
              accessibilityLabel="Choose payment history status"
              accessibilityRole="button"
              onPress={() => setActivePicker("status")}
              style={[
                styles.historyDateButton,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.historyDateButtonLabel,
                  { color: palette.onSurface },
                ]}
              >
                {status || "All statuses"}
              </Text>
              <MaterialCommunityIcons
                color={palette.onSurfaceMuted}
                name="chevron-down"
                size={20}
              />
            </Pressable>
          </View>
          <TextInput
            accessibilityLabel="Filter payment history by external reference"
            editable
            onChangeText={setReference}
            placeholder="External reference"
            placeholderTextColor={palette.onSurfaceMuted}
            style={[
              styles.input,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                color: palette.onSurface,
              },
            ]}
            value={reference}
          />
          <TextInput
            accessibilityLabel="Filter payment history by cashier email"
            autoCapitalize="none"
            editable
            inputMode="email"
            onChangeText={setCashier}
            placeholder="Cashier email"
            placeholderTextColor={palette.onSurfaceMuted}
            style={[
              styles.input,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                color: palette.onSurface,
              },
            ]}
            value={cashier}
          />
      {hasInvalidDateRange ? (
        <Text
          accessibilityRole="alert"
          style={[styles.errorText, { color: palette.error }]}
        >
          The end date cannot be before the start date.
        </Text>
      ) : null}
          <Pressable
            accessibilityLabel="Clear payment history filters"
            accessibilityRole="button"
            onPress={clearFilters}
            style={[styles.textButton, { borderColor: palette.border }]}
          >
            <Text
              style={[styles.textButtonLabel, { color: palette.onSurface }]}
            >
              Clear
            </Text>
          </Pressable>
        </View>
      </Sheet>
      <HistoryFilterPicker
        onClose={() => setActivePicker(null)}
        onSelect={(value) => {
          if (activePicker === "mode") setModeOfPayment(value);
          if (activePicker === "status") {
            setStatus(value as "Cancelled" | "Submitted" | "");
          }
          setActivePicker(null);
        }}
        options={
          activePicker === "mode"
            ? [
                { label: "All payment modes", value: "" },
                ...paymentModes.map((mode) => ({
                  label: mode.mode_of_payment,
                  value: mode.mode_of_payment,
                })),
              ]
            : [
                { label: "All statuses", value: "" },
                { label: "Submitted", value: "Submitted" },
                { label: "Cancelled", value: "Cancelled" },
              ]
        }
        selected={activePicker === "mode" ? modeOfPayment : status}
        title={activePicker === "mode" ? "Payment mode" : "Payment status"}
        visible={Boolean(activePicker)}
      />
      {activeDatePicker ? (
        <DateTimePicker
          maximumDate={
            activeDatePicker === "from" && toDate
              ? dateFromInput(toDate)
              : undefined
          }
          minimumDate={
            activeDatePicker === "to" && fromDate
              ? dateFromInput(fromDate)
              : undefined
          }
          mode="date"
          negativeButton={{ label: "Cancel" }}
          onDismiss={() => setActiveDatePicker(null)}
          onValueChange={(_event, selectedDate) => selectDate(selectedDate)}
          positiveButton={{ label: "Select" }}
          value={
            activeDatePicker === "from" && fromDate
              ? dateFromInput(fromDate)
              : activeDatePicker === "to" && toDate
                ? dateFromInput(toDate)
                : new Date()
          }
        />
      ) : null}
      {isOffline && !hasHistoryRecords ? (
        <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
          Reconnect to load payment history.
        </Text>
      ) : history.isLoading ? (
        <View style={styles.reconciliationLoading}>
          <ActivityIndicator color={palette.primary} size="small" />
          <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
            Loading payments…
          </Text>
        </View>
      ) : history.error ? (
        <Text
          accessibilityRole="alert"
          style={[styles.errorText, { color: palette.error }]}
        >
          {history.error}
        </Text>
      ) : history.data ? (
        history.data.payments.length ? (
          <View style={styles.paymentHistoryList}>
            {history.data.payments.map((payment) => (
              <PaymentHistoryRowCard
                allowInvoiceDetails={allowInvoiceDetails}
                currency={currency}
                currencyPrecision={currencyPrecision}
                key={payment.name}
                payment={payment}
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
            No customer payments match these filters.
          </Text>
        )
      ) : null}
      <PosCacheStatus
        isOffline={isOffline && hasHistoryRecords}
        isRefreshing={history.isRefreshing}
        isStale={history.isStale}
        lastUpdated={history.lastUpdated}
      />
    </View>
  );
}

function HistoryFilterPicker({
  onClose,
  onSelect,
  options,
  selected,
  title,
  visible,
}: {
  onClose: () => void;
  onSelect: (value: string) => void;
  options: { label: string; value: string }[];
  selected: string;
  title: string;
  visible: boolean;
}) {
  const palette = useSellingPalette();
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible>
      <View
        style={[styles.historyPickerScrim, { backgroundColor: palette.scrim }]}
      >
        <Pressable
          accessibilityLabel="Close payment history filter options"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.historyPickerSheet,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              paddingBottom: Math.max(insets.bottom, spacing.md),
            },
          ]}
        >
          <View
            style={[
              styles.historyPickerHandle,
              { backgroundColor: palette.border },
            ]}
          />
          <Text style={[styles.sectionTitle, { color: palette.onSurface }]}>
            {title}
          </Text>
          {options.map((option) => {
            const isSelected = selected === option.value;
            return (
              <Pressable
                accessibilityLabel={option.label}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                key={option.value || "all"}
                onPress={() => onSelect(option.value)}
                style={[
                  styles.historyPickerOption,
                  {
                    backgroundColor: isSelected
                      ? palette.surfaceContainerHigh
                      : palette.surfaceContainer,
                    borderColor: isSelected ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text
                  style={[styles.textButtonLabel, { color: palette.onSurface }]}
                >
                  {option.label}
                </Text>
                <MaterialCommunityIcons
                  color={isSelected ? palette.primary : palette.onSurfaceMuted}
                  name={isSelected ? "radiobox-marked" : "radiobox-blank"}
                  size={22}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

function PaymentHistoryRowCard({
  allowInvoiceDetails,
  currency,
  currencyPrecision,
  payment,
}: {
  currency: string;
  currencyPrecision: number;
  payment: PosPaymentHistoryRow;
  allowInvoiceDetails: boolean;
}) {
  const palette = useSellingPalette();
  const [open, setOpen] = useState(false);
  const cancelled = payment.status === "Cancelled";

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View payment ${payment.name}`}
        onPress={() => setOpen(true)}
        style={{
          paddingVertical: 16,
          gap: 8,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderColor: palette.border,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <Text
            style={{
              flex: 1,
              color: palette.onSurface,
              fontFamily: typography.fontFamily.semibold,
            }}
          >
            {payment.customer_name || payment.customer}
          </Text>
          <Text
            style={{
              color: palette.onSurface,
              fontFamily: typography.fontFamily.semibold,
              fontVariant: ["tabular-nums"],
            }}
          >
            {formatPosCurrency(
              payment.received_amount,
              currency,
              currencyPrecision,
            )}
          </Text>
        </View>
        <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>
          {payment.name}
        </Text>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text
            style={{ color: palette.onSurfaceMuted, fontSize: 12, flex: 1 }}
          >
            {formatDate(payment.posting_date)} ·{" "}
            {payment.mode_of_payment || "—"}
          </Text>
          <Text
            style={{
              color: cancelled ? palette.error : palette.success,
              fontSize: 12,
            }}
          >
            {payment.status}
          </Text>
        </View>
      </Pressable>
      <Sheet visible={open} title={payment.name} onClose={() => setOpen(false)}>
        <View
          style={[
            styles.paymentHistoryRow,
            {
              backgroundColor: palette.surfaceContainer,
              borderColor: palette.border,
            },
          ]}
        >
          <View style={styles.historyHeader}>
            <View style={styles.reconciliationRowDetails}>
              <HistoryRecordLink doctype="Payment Entry" name={payment.name} />
              <Text
                style={[styles.customerMeta, { color: palette.onSurfaceMuted }]}
              >
                {payment.reference_no || "No external reference"}
              </Text>
            </View>
            <Text
              style={[
                styles.historyStatus,
                { color: cancelled ? palette.error : palette.success },
              ]}
            >
              {payment.status}
            </Text>
          </View>
          {payment.closing_entry ? (
            <Text
              style={[
                styles.historyShiftClosed,
                { color: palette.onSurfaceMuted },
              ]}
            >
              Shift closed
            </Text>
          ) : null}
          <View style={styles.historyDetails}>
            <View style={styles.historyDetail}>
              <Text
                style={[
                  styles.historyDetailLabel,
                  { color: palette.onSurfaceMuted },
                ]}
              >
                Customer
              </Text>
              <Text style={[styles.customerMeta, { color: palette.onSurface }]}>
                {payment.customer_name || payment.customer}
              </Text>
              <Text
                style={[styles.customerMeta, { color: palette.onSurfaceMuted }]}
              >
                Cashier: {payment.cashier || "-"}
              </Text>
            </View>
            <View style={styles.historyDetail}>
              <Text
                style={[
                  styles.historyDetailLabel,
                  { color: palette.onSurfaceMuted },
                ]}
              >
                Date / mode
              </Text>
              <Text style={[styles.customerMeta, { color: palette.onSurface }]}>
                {formatDate(payment.posting_date)} ·{" "}
                {payment.mode_of_payment || "-"}
              </Text>
            </View>
          </View>
          <View
            style={{
              backgroundColor: palette.surfaceContainer,
              borderRadius: radii.md,
              padding: 16,
              gap: 12,
            }}
          >
            <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>
              Received
            </Text>
            <Text
              style={{
                color: palette.onSurface,
                fontSize: 24,
                fontFamily: typography.fontFamily.semibold,
                fontVariant: ["tabular-nums"],
              }}
            >
              {formatPosCurrency(
                payment.received_amount,
                currency,
                currencyPrecision,
              )}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
              <HistoryAmount
                amount={payment.allocated_amount}
                currency={currency}
                currencyPrecision={currencyPrecision}
                label="Allocated"
              />
              <HistoryAmount
                amount={payment.unallocated_amount}
                currency={currency}
                currencyPrecision={currencyPrecision}
                label="Unallocated"
              />
            </View>
          </View>
          {payment.references.length ? (
            <HistoryAssociatedRows
              allowInvoiceDetails={allowInvoiceDetails}
              currency={currency}
              currencyPrecision={currencyPrecision}
              rows={payment.references.map((reference) => ({
                amount: reference.allocated_amount,
                doctype: reference.reference_doctype,
                label: reference.reference_name,
                meta: reference.reference_doctype,
              }))}
              title="Invoice allocations"
            />
          ) : null}
          {payment.gateway_links?.length ? (
            <HistoryAssociatedRows
              currency={currency}
              currencyPrecision={currencyPrecision}
              rows={payment.gateway_links.map((gatewayLink) => ({
                amount: undefined,
                doctype: "VunaPOS Gateway Payment Link",
                label:
                  gatewayLink.transaction_reference || gatewayLink.source_name,
                meta: `${gatewayLink.source_doctype} · ${gatewayLink.status}`,
                recordName: gatewayLink.name,
              }))}
              title="Gateway payments"
            />
          ) : null}
        </View>
      </Sheet>
    </>
  );
}

function HistoryAssociatedRows({
  allowInvoiceDetails = false,
  currency,
  currencyPrecision,
  rows,
  title,
}: {
  currency: string;
  currencyPrecision: number;
  rows: {
    amount?: number;
    doctype: string;
    label: string;
    meta: string;
    recordName?: string;
  }[];
  title: string;
  allowInvoiceDetails?: boolean;
}) {
  const palette = useSellingPalette();

  return (
    <View
      style={[
        styles.historyAssociatedRows,
        { borderColor: palette.borderSubtle },
      ]}
    >
      <Text
        style={[styles.historyDetailLabel, { color: palette.onSurfaceMuted }]}
      >
        {title}
      </Text>
      {rows.map((row, index) => (
        <View
          key={`${row.meta}-${row.label}-${index}`}
          style={styles.historyAssociatedRow}
        >
          <View style={styles.reconciliationRowDetails}>
            <HistoryRecordLink
              allowInvoiceDetails={allowInvoiceDetails}
              doctype={row.doctype}
              label={row.label}
              name={row.recordName || row.label}
            />
            <Text
              style={[styles.customerMeta, { color: palette.onSurfaceMuted }]}
            >
              {row.meta}
            </Text>
          </View>
          {row.amount !== undefined ? (
            <Text style={[styles.invoiceAmount, { color: palette.onSurface }]}>
              {formatPosCurrency(row.amount, currency, currencyPrecision)}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function HistoryRecordLink({
  doctype, name, label = name, allowInvoiceDetails = false,
}: { doctype: string; name: string; label?: string; allowInvoiceDetails?: boolean }) {
  const palette = useSellingPalette();
  const [documents, setDocuments] = useState<{ name: string; doctype: string }[]>([]);
  const current = documents[documents.length - 1];
  const canOpen = allowInvoiceDetails && ["Sales Invoice", "POS Invoice", "Sales Order"].includes(doctype);
  const close = () => setDocuments(previous => previous.slice(0, -1));
  if (!canOpen) return <Text style={{ color: palette.onSurface }}>{label}</Text>;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${doctype} ${name}`}
      style={styles.historyRecordLinkButton} onPress={() => setDocuments([{ name, doctype }])}>
      <Text style={[styles.historyRecordLinkLabel, { color: palette.primary }]}>{label}</Text>
      <MaterialCommunityIcons color={palette.primary} name="chevron-right" size={18} />
    </Pressable>
    <Modal visible={!!current} onRequestClose={close} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.surface }}>
        {current && <PosInvoiceDetailsScreen invoiceName={current.name} invoiceDoctype={current.doctype}
          onBack={close} onOpenReturn={row => setDocuments(previous => [...previous, { name: row.name, doctype: current.doctype }])} />}
      </SafeAreaView>
    </Modal>
  </>;
}

function HistoryAmount({
  amount,
  currency,
  currencyPrecision,
  label,
}: {
  amount: number;
  currency: string;
  currencyPrecision: number;
  label: string;
}) {
  const palette = useSellingPalette();

  return (
    <View style={styles.historyAmount}>
      <Text
        style={[styles.historyDetailLabel, { color: palette.onSurfaceMuted }]}
      >
        {label}
      </Text>
      <Text style={[styles.invoiceAmount, { color: palette.onSurface }]}>
        {formatPosCurrency(amount, currency, currencyPrecision)}
      </Text>
    </View>
  );
}

function ReceivePaymentContext({
  currency,
  currencyPrecision,
  initialCustomer,
  initialInvoice,
  paymentModes,
  posProfile,
  customerComboRef,
}: {
  currency: string;
  currencyPrecision: number;
  initialCustomer?: PosSaleCustomer;
  initialInvoice?: string;
  paymentModes: PosPaymentMode[];
  posProfile?: string;
  customerComboRef: RefObject<PosCustomerComboBoxHandle | null>;
}) {
  const toast = useToast();
  const [gatewayVisible, setGatewayVisible] = useState(false);
  const { width } = useWindowDimensions();
  const [remarksOpen, setRemarksOpen] = useState(false);
  const palette = useSellingPalette();
  const [selectedCustomer, setSelectedCustomer] =
    useState<PosCustomerSearchResult | null>(initialCustomer ?? null);
  const [selectedInvoice, setSelectedInvoice] = useState<string | null>(
    initialInvoice ?? null,
  );
  const [paymentFor, setPaymentFor] = useState<"customer" | "invoice">(initialInvoice ? "invoice" : "customer");
  const [paymentForOpen, setPaymentForOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [hasEditedAmount, setHasEditedAmount] = useState(false);
  const defaultMode =
    paymentModes.find((mode) => mode.default)?.mode_of_payment ||
    paymentModes[0]?.mode_of_payment ||
    "";
  const [mode, setMode] = useState(defaultMode);
  const [referenceNo, setReferenceNo] = useState("");
  const [referenceDate, setReferenceDate] = useState(today());
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [gatewayLink, setGatewayLink] = useState<PosGatewayPaymentLink | null>(
    null,
  );
  const [gatewayMethod, setGatewayMethod] = useState<"STK" | "C2B">("STK");
  const [gatewayPhone, setGatewayPhone] = useState("");
  const [gatewayAttempted, setGatewayAttempted] = useState(false);
  const gatewayPhoneRef = useRef<TextInput>(null);
  const gatewayAmountRef = useRef<TextInput>(null);
  const [c2bQuery, setC2bQuery] = useState("");
  const [c2bResults, setC2bResults] = useState<PosC2BGatewayPayment[]>([]);
  const [isC2bSearching, setIsC2bSearching] = useState(false);
  const [hasC2bSearched, setHasC2bSearched] = useState(false);
  const gatewayIdempotencyKey = useRef<string | null>(null);
  const customerDetails = usePosCustomerDetails({
    customer: selectedCustomer?.customer || "",
    posProfile,
  });
  const outstandingInvoices = (customerDetails.data?.invoices || []).filter(
    (invoice) => !invoice.is_return && invoice.outstanding_amount > 0,
  );
  const initialInvoiceAmount =
    !hasEditedAmount && selectedInvoice === initialInvoice
      ? outstandingInvoices.find((invoice) => invoice.name === initialInvoice)
          ?.outstanding_amount
      : undefined;
  const paymentAmountInput =
    amount ||
    (initialInvoiceAmount === undefined ? "" : String(initialInvoiceAmount));
  const activeMode = paymentModes.some(
    (paymentMode) => paymentMode.mode_of_payment === mode,
  )
    ? mode
    : defaultMode;
  const selectedMode = paymentModes.find(
    (paymentMode) => paymentMode.mode_of_payment === activeMode,
  );
  const requiresReference = Boolean(selectedMode?.requires_reference);
  const isGatewayMode = Boolean(selectedMode?.payment_gateway);
  const hasInvalidAmount =
    Boolean(paymentAmountInput.trim()) &&
    (!Number.isFinite(Number(paymentAmountInput)) ||
      Number(paymentAmountInput) <= 0);
  const receivePayment = useReceiveCustomerPayment();
  const gatewayPayment = useGatewayPayment();
  useEffect(() => {
    const message = customerDetails.error;
    if (message) {
      toast.error(message, {
        title: "Could not load payment customer",
        dedupeKey: `receive-customer-error:${message}`,
      });
    }
  }, [customerDetails.error, toast]);
  useEffect(() => {
    const message =
      validationError || receivePayment.error || gatewayPayment.error;
    if (message) {
      toast.error(message, {
        dedupeKey: `receive-payment-error:${message}`,
        title: "Payment needs attention",
      });
    }
  }, [gatewayPayment.error, receivePayment.error, toast, validationError]);
  const hasRequiredReference =
    !requiresReference || Boolean(referenceNo.trim() && referenceDate);
  const [receiveAttempted, setReceiveAttempted] = useState(false);
  const amountInputRef = useRef<TextInput>(null);
  const referenceInputRef = useRef<TextInput>(null);
  const amountIssue = hasInvalidAmount || (receiveAttempted && !paymentAmountInput.trim());
  const referenceIssue = receiveAttempted && !isGatewayMode && requiresReference && !referenceNo.trim();
  const dateIssue = receiveAttempted && !isGatewayMode && requiresReference && !referenceDate;
  const gatewayLocked = Boolean(
    gatewayPayment.isWorking ||
    (gatewayLink && !["Failed", "Cancelled"].includes(gatewayLink.status)),
  );
  const gatewayPending = Boolean(
    gatewayLink &&
    !["Paid", "Failed", "Cancelled"].includes(gatewayLink.status),
  );
  const isGatewayVerified = gatewayLink?.status === "Paid";
  const gatewayAmountInvalid = gatewayAttempted && (!Number.isFinite(Number(paymentAmountInput)) || Number(paymentAmountInput) <= 0);
  const gatewayPhoneInvalid = gatewayAttempted && !gatewayPhone.trim();
  const canSubmit = Boolean(
    (paymentFor !== "invoice" || selectedInvoice) &&
    !receivePayment.isSubmitting &&
    selectedCustomer &&
    posProfile &&
    mode &&
    !gatewayPayment.isWorking &&
    (!isGatewayMode || isGatewayVerified),
  );

  const updateGatewayPaymentFromRealtime = useCallback(
    (nextGatewayLink: PosGatewayPaymentLink) => {
      setGatewayLink((current) =>
        current?.name === nextGatewayLink.name ? nextGatewayLink : current,
      );
    },
    [],
  );
  useGatewayPaymentRealtime(updateGatewayPaymentFromRealtime);

  useEffect(() => {
    if (
      !gatewayLink ||
      (gatewayLink.status !== "Draft" && gatewayLink.status !== "Pending")
    )
      return;
    const timeout = setTimeout(() => {
      void gatewayPayment
        .getStatus(gatewayLink.name)
        .then((nextGatewayLink) => {
          if (nextGatewayLink) setGatewayLink(nextGatewayLink);
        });
    }, 3000);
    return () => clearTimeout(timeout);
  }, [gatewayLink, gatewayPayment]);

  function selectCustomer(customer: PosCustomerSearchResult) {
    if (gatewayLocked || receivePayment.isSubmitting) return;
    setSelectedCustomer(customer);
    setSelectedInvoice(null);
    setAmount("");
    setHasEditedAmount(false);
    setGatewayPhone(customer.mobile || "");
    clearGatewayState();
  }

  function selectInvoice(invoice: {
    name: string;
    outstanding_amount: number;
  }) {
    if (gatewayLocked || receivePayment.isSubmitting) return;
    setSelectedInvoice(invoice.name);
    setPaymentFor("invoice");
    setAmount(String(invoice.outstanding_amount));
    setHasEditedAmount(true);
    clearGatewayState();
  }

  function selectAdvance() {
    if (gatewayLocked || receivePayment.isSubmitting) return;
    setSelectedInvoice(null);
    setPaymentFor("customer");
    setAmount("");
    setHasEditedAmount(true);
    clearGatewayState();
  }

  function changeMode(nextMode: string) {
    if (gatewayLocked || receivePayment.isSubmitting) return;
    setMode(nextMode);
    setReferenceNo("");
    setReferenceDate(today());
    clearGatewayState();
  }

  function changeAmount(nextAmount: string) {
    if (gatewayLocked || receivePayment.isSubmitting) return;
    setAmount(nextAmount);
    setHasEditedAmount(true);
    clearGatewayState();
  }

  function clearGatewayState() {
    setGatewayLink(null);
    setC2bQuery("");
    setC2bResults([]);
    setHasC2bSearched(false);
    gatewayIdempotencyKey.current = null;
  }

  function gatewayKey() {
    if (!selectedMode) return null;
    if (!gatewayIdempotencyKey.current) {
      gatewayIdempotencyKey.current = createGatewayIdempotencyKey(
        selectedMode.mode_of_payment,
      );
    }
    return gatewayIdempotencyKey.current;
  }

  async function initiateStkPayment() {
    if (gatewayLocked) return;
    setGatewayAttempted(true);
    const paymentAmount = Number(paymentAmountInput);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) { gatewayAmountRef.current?.focus(); return; }
    if (!gatewayPhone.trim()) { gatewayPhoneRef.current?.focus(); return; }
    const idempotencyKey = gatewayKey();
    if (
      !selectedCustomer ||
      !posProfile ||
      !selectedMode ||
      !idempotencyKey ||
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0 ||
      !gatewayPhone.trim()
    )
      return;
    const nextGatewayLink = await gatewayPayment.initiate({
      amount: paymentAmount,
      currency,
      customer: selectedCustomer.customer,
      idempotencyKey,
      modeOfPayment: selectedMode.mode_of_payment,
      phoneNumber: gatewayPhone.trim(),
      posProfile,
    });
    if (nextGatewayLink) setGatewayLink(nextGatewayLink);
  }

  async function refreshGatewayPayment() {
    if (!gatewayLink) return;
    const nextGatewayLink = await gatewayPayment.getStatus(gatewayLink.name);
    if (nextGatewayLink) setGatewayLink(nextGatewayLink);
  }

  async function cancelGatewayPayment() {
    if (!gatewayLink) return;
    const cancelledLink = await gatewayPayment.cancel(gatewayLink.name);
    if (cancelledLink) clearGatewayState();
  }

  async function searchC2BGatewayPayments() {
    if (
      !selectedCustomer ||
      !posProfile ||
      !selectedMode ||
      c2bQuery.trim().length < 3
    )
      return;
    setIsC2bSearching(true);
    setHasC2bSearched(true);
    const payments = await gatewayPayment.searchC2B({
      currency,
      customer: selectedCustomer.customer,
      modeOfPayment: selectedMode.mode_of_payment,
      posProfile,
      query: c2bQuery.trim(),
    });
    setC2bResults(payments || []);
    setIsC2bSearching(false);
  }

  async function attachC2BGatewayPayment(payment: PosC2BGatewayPayment) {
    const paymentAmount = Number(paymentAmountInput);
    const idempotencyKey = gatewayKey();
    if (
      !selectedCustomer ||
      !posProfile ||
      !selectedMode ||
      !idempotencyKey ||
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0
    )
      return;
    const nextGatewayLink = await gatewayPayment.attachC2B({
      amount: paymentAmount,
      currency,
      customer: selectedCustomer.customer,
      idempotencyKey,
      modeOfPayment: selectedMode.mode_of_payment,
      posProfile,
      transactionReference: payment.transaction_id,
    });
    if (nextGatewayLink) setGatewayLink(nextGatewayLink);
  }

  async function submitPayment() {
    if (receivePayment.isSubmitting || gatewayPayment.isWorking) return;
    setReceiveAttempted(true);
    setValidationError(null);
    if (paymentFor === "invoice" && !selectedInvoice) {
      setValidationError("Select an invoice before receiving payment.");
      return;
    }
    const paymentAmount = Number(paymentAmountInput);
    if (!selectedCustomer || !posProfile) {
      setValidationError("Select a customer before receiving a payment.");
      return;
    }
    if (!mode) {
      setValidationError("Select a payment mode before receiving a payment.");
      return;
    }
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      amountInputRef.current?.focus();
      return;
    }
    if (isGatewayMode && !isGatewayVerified) {
      setValidationError(
        "Collect and verify this gateway payment before submitting it.",
      );
      return;
    }
    if (!hasRequiredReference) {
      if (!referenceNo.trim()) referenceInputRef.current?.focus();
      else setDatePickerVisible(true);
      return;
    }

    const payment = await receivePayment.receive({
      amount: paymentAmount,
      customer: selectedCustomer.customer,
      gatewayPaymentLink: isGatewayMode ? gatewayLink?.name : undefined,
      invoice: selectedInvoice || undefined,
      modeOfPayment: mode,
      posProfile,
      referenceDate:
        !isGatewayMode && (requiresReference || referenceNo.trim())
          ? referenceDate
          : undefined,
      referenceNo: !isGatewayMode ? referenceNo.trim() || undefined : undefined,
      remarks: remarks.trim() || undefined,
    });
    if (!payment) return;

    toast.success(`Payment Entry ${payment.name} was submitted successfully.`, {
      title: "Payment received",
    });
    setAmount("");
    setReceiveAttempted(false);
    setHasEditedAmount(true);
    setSelectedInvoice(null);
    setReferenceNo("");
    setReferenceDate(today());
    setRemarks("");
    clearGatewayState();
    customerDetails.reload();
  }

  return (
    <View
      style={[
        styles.receiveCard,
        { width: "100%", maxWidth: 640, alignSelf: "center" },
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      {width >= 768 && <Text style={[styles.sectionTitle, { color: palette.onSurface }]}>
        Receive payment
      </Text>}

      {width >= 768 && <Text style={[styles.fieldLabel, { color: palette.onSurface }]}>
        Customer
      </Text>}
      <PosCustomerComboBox
        accessibilityLabel="Search payment customers"
        allowCustomerCreation={false}
        floatingOptions
        selectedCustomer={selectedCustomer}
        disabled={gatewayLocked || receivePayment.isSubmitting}
        onSelect={selectCustomer}
        optionAccessibilityPrefix="Select payment customer"
        placeholder="Search customer, phone, or email"
        posProfile={posProfile}
        ref={customerComboRef}
      />

      {selectedCustomer ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear payment customer"
            disabled={gatewayLocked || receivePayment.isSubmitting}
            onPress={() => {
              setSelectedCustomer(null);
              setSelectedInvoice(null);
              setAmount("");
              clearGatewayState();
            }}
            style={{
              minHeight: 44,
              alignSelf: "flex-end",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: palette.onSurfaceMuted }}>
              Clear customer
            </Text>
          </Pressable>
          <View style={{ marginTop: spacing.sm }}>
            <Text style={{ position: "absolute", top: -8, left: 12, zIndex: 1, paddingHorizontal: 4, backgroundColor: palette.surface, color: palette.onSurfaceMuted, fontSize: typography.size.small }}>Payment for</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Payment for" disabled={gatewayLocked || receivePayment.isSubmitting}
              onPress={() => setPaymentForOpen(true)}
              style={[styles.input, { minHeight: 48, borderColor: palette.border, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]}>
              <Text style={{ color: palette.onSurface }}>{paymentFor === "customer" ? "Customer" : "Invoice"}</Text>
              <MaterialCommunityIcons name="chevron-down" size={20} color={palette.onSurfaceMuted} />
            </Pressable>
          </View>
          <HistoryFilterPicker title="Payment for" visible={paymentForOpen} selected={paymentFor}
            options={[{ label: "Customer", value: "customer" }, { label: "Invoice", value: "invoice" }]}
            onClose={() => setPaymentForOpen(false)}
            onSelect={value => {
              setPaymentForOpen(false);
              if (gatewayLocked || receivePayment.isSubmitting || value === paymentFor) return;
              if (value === "customer") selectAdvance();
              else { setPaymentFor("invoice"); setSelectedInvoice(null); setAmount(""); setHasEditedAmount(true); clearGatewayState(); }
            }} />
          {paymentFor === "invoice" && <>
          {customerDetails.isLoading ? (
            <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
              Loading outstanding invoices…
            </Text>
          ) : null}
          {customerDetails.error ? (
            <Text
              accessibilityRole="alert"
              style={[styles.errorText, { color: palette.error }]}
            >
              {customerDetails.error}
            </Text>
          ) : null}
          {!customerDetails.isLoading && !customerDetails.error ? (
            <View style={styles.invoiceOptions}>
              {outstandingInvoices.map((invoice) => {
                const active = selectedInvoice === invoice.name;
                const invoiceCurrency = invoice.currency || currency;
                return (
                  <Pressable
                    accessibilityLabel={`Apply payment to ${invoice.name}`}
                    accessibilityRole="button"
                    key={invoice.name}
                    disabled={gatewayLocked || receivePayment.isSubmitting}
                    onPress={() => selectInvoice(invoice)}
                    style={[
                      styles.invoiceOption,
                      {
                        backgroundColor: active
                          ? palette.surfaceContainerHigh
                          : palette.surface,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <View style={styles.invoiceRow}>
                      <Text
                        style={[
                          styles.invoiceTitle,
                          { color: palette.onSurface },
                        ]}
                      >
                        {invoice.name}
                      </Text>
                      <Text
                        style={[
                          styles.invoiceAmount,
                          { color: palette.onSurface },
                        ]}
                      >
                        {formatPosCurrency(
                          invoice.outstanding_amount,
                          invoiceCurrency,
                          currencyPrecision,
                        )}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.customerMeta,
                        { color: palette.onSurfaceMuted },
                      ]}
                    >
                      Outstanding balance
                    </Text>
                  </Pressable>
                );
              })}
              {!outstandingInvoices.length ? (
                <Text
                  style={[styles.stateText, { color: palette.onSurfaceMuted }]}
                >
                  No outstanding invoices for this customer.
                </Text>
              ) : null}
            </View>
          ) : null}
          </>}
          <MobileField label={<Text style={[styles.fieldLabel, { color: palette.onSurface }]}>
            Amount to receive ({currency})
          </Text>}>
<TextInput
            accessibilityLabel="Receive payment amount"
            ref={amountInputRef}
            accessibilityHint={amountIssue ? "Enter an amount greater than zero." : undefined}
            editable={!gatewayLocked && !receivePayment.isSubmitting}
            inputMode="decimal"
            keyboardType="decimal-pad"
            onChangeText={changeAmount}
            placeholder="0.00"
            placeholderTextColor={palette.onSurfaceMuted}
            style={[
              styles.input,
              { fontSize: 22, fontVariant: ["tabular-nums"], minHeight: 56 },
              {
                backgroundColor: palette.surfaceContainer,
                borderColor: palette.border,
                color: palette.onSurface,
              },
              amountIssue && { borderColor: palette.error },
            ]}
            value={paymentAmountInput}
          />
</MobileField>
          {amountIssue ? (
            <Text
              accessibilityRole="alert"
              style={[styles.errorText, { color: palette.error }]}
            >
              Enter an amount greater than zero.
            </Text>
          ) : null}

          <Text style={[styles.fieldLabel, { color: palette.onSurface }]}>
            Payment mode
          </Text>
          {paymentModes.length ? (
            <View style={styles.paymentModeOptions}>
              {paymentModes.map((paymentMode) => {
                const active = paymentMode.mode_of_payment === activeMode;
                return (
                  <Pressable
                    accessibilityLabel={`Payment mode ${paymentMode.mode_of_payment}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    key={paymentMode.mode_of_payment}
                    disabled={gatewayLocked || receivePayment.isSubmitting}
                    onPress={() => changeMode(paymentMode.mode_of_payment)}
                    style={[
                      styles.paymentModeOption,
                      {
                        backgroundColor: active
                          ? palette.surfaceContainerHigh
                          : palette.surface,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.invoiceTitle,
                        { color: palette.onSurface },
                      ]}
                    >
                      {paymentMode.mode_of_payment}
                    </Text>
                    {paymentMode.default ? (
                      <Text
                        style={[
                          styles.customerMeta,
                          { color: palette.onSurfaceMuted },
                        ]}
                      >
                        Default
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text
              accessibilityRole="alert"
              style={[styles.errorText, { color: palette.error }]}
            >
              No payment mode is configured for this POS Profile.
            </Text>
          )}

          {!isGatewayMode ? (
            <>
              <MobileField label={<Text style={[styles.fieldLabel, { color: palette.onSurface }]}>
                Reference number{requiresReference ? " *" : ""}
              </Text>}>
<TextInput
                accessibilityLabel="Payment reference number"
                ref={referenceInputRef}
                accessibilityHint={referenceIssue ? "Enter the payment reference number." : undefined}
                onChangeText={setReferenceNo}
                placeholder={
                  requiresReference
                    ? "Required for this payment mode"
                    : "Optional reference"
                }
                placeholderTextColor={palette.onSurfaceMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.surfaceContainer,
                    borderColor: palette.border,
                    color: palette.onSurface,
                  },
                  referenceIssue && { borderColor: palette.error },
                ]}
                value={referenceNo}
                editable={!receivePayment.isSubmitting}
              />
</MobileField>
              {referenceIssue && <Text accessibilityRole="alert" style={{ color: palette.error }}>Enter the payment reference number.</Text>}
              {requiresReference || referenceNo ? (
                <>
                  <MobileField label={<Text
                    style={[styles.fieldLabel, { color: palette.onSurface }]}
                  >
                    Reference date{requiresReference ? " *" : ""}
                  </Text>}>
<Pressable
                    accessibilityLabel="Choose payment reference date"
                    accessibilityHint={dateIssue ? "Select the reference date." : undefined}
                    disabled={receivePayment.isSubmitting}
                    accessibilityRole="button"
                    onPress={() => setDatePickerVisible(true)}
                    style={[
                      styles.datePickerButton,
                      {
                        backgroundColor: palette.surfaceContainer,
                        borderColor: dateIssue ? palette.error : palette.border,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      color={palette.onSurfaceMuted}
                      name="calendar-month-outline"
                      size={20}
                    />
                    <Text
                      style={[
                        styles.datePickerButtonLabel,
                        { color: palette.onSurface },
                      ]}
                    >
                      {formatDate(referenceDate)}
                    </Text>
                  </Pressable>
</MobileField>
                  {dateIssue && <Text accessibilityRole="alert" style={{ color: palette.error }}>Select the reference date.</Text>}
                  {datePickerVisible ? (
                    <DateTimePicker
                      mode="date"
                      negativeButton={{ label: "Cancel" }}
                      onDismiss={() => setDatePickerVisible(false)}
                      onValueChange={(_event, selectedDate) => {
                        setReferenceDate(dateInputValue(selectedDate));
                        setDatePickerVisible(false);
                      }}
                      positiveButton={{ label: "Select" }}
                      value={dateFromInput(referenceDate)}
                    />
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          {isGatewayMode ? (
            <>
              <View
                style={[
                  styles.gatewayPanel,
                  {
                    backgroundColor: palette.surfaceContainer,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text
                  style={[styles.sectionTitle, { color: palette.onSurface }]}
                >
                  Gateway payment
                </Text>
                <Text style={{ color: palette.onSurfaceMuted }}>
                  {activeMode} ·{" "}
                  {formatPosCurrency(
                    Number(paymentAmountInput) || 0,
                    currency,
                    currencyPrecision,
                  )}
                </Text>
                <Text
                  style={{
                    color: isGatewayVerified
                      ? palette.success
                      : palette.onSurface,
                  }}
                >
                  {isGatewayVerified
                    ? "Payment verified"
                    : gatewayLink?.status || "Not verified"}
                  {gatewayLink?.transaction_reference
                    ? " · " + gatewayLink.transaction_reference
                    : ""}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Verify payment"
                  disabled={paymentFor === "invoice" && !selectedInvoice}
                  onPress={() => { setGatewayAttempted(false); setGatewayVisible(true); }}
                  style={[styles.textButton, { borderColor: palette.border }]}
                >
                  <Text style={{ color: palette.primary }}>
                    {isGatewayVerified
                      ? "View verification"
                      : gatewayPending
                        ? "Check payment"
                        : "Verify payment"}
                  </Text>
                </Pressable>
              </View>
              <GatewayDialogFrame
                visible={gatewayVisible}
                channel={activeMode}
                locked={gatewayPayment.isWorking || gatewayPending}
                onClose={() => setGatewayVisible(false)}
              >
                <Text style={{ color: palette.onSurface }}>
                  Amount ({currency})
                </Text>
                <TextInput
                  accessibilityLabel="Gateway payment amount"
                  ref={gatewayAmountRef}
                  accessibilityHint={gatewayAmountInvalid ? "Enter an amount greater than zero." : undefined}
                  value={paymentAmountInput}
                  editable={!gatewayLocked}
                  onChangeText={changeAmount}
                  keyboardType="decimal-pad"
                  style={[
                    styles.input,
                    {
                      color: palette.onSurface,
                      borderColor: gatewayAmountInvalid ? palette.error : palette.border,
                      fontSize: 22,
                      fontVariant: ["tabular-nums"],
                    },
                  ]}
                />
                {gatewayAmountInvalid && <Text accessibilityRole="alert" style={{ color: palette.error }}>Enter an amount greater than zero.</Text>}
                {gatewayLocked ? (
                  <>
                    <Text
                      style={[
                        styles.sectionTitle,
                        { color: palette.onSurface },
                      ]}
                    >
                      {isGatewayVerified
                        ? "Payment verified"
                        : "Awaiting payment confirmation"}
                    </Text>
                    <Text style={{ color: palette.onSurfaceMuted }}>
                      {gatewayLink?.transaction_reference ||
                        "Check the payment status before trying again."}
                    </Text>
                  </>
                ) : (
                  <>
                    <View style={styles.gatewayMethodOptions}>
                      {(["STK", "C2B"] as const).map((method) => {
                        const active = gatewayMethod === method;
                        return (
                          <Pressable
                            accessibilityLabel={
                              method === "STK"
                                ? "Use STK Push"
                                : "Find C2B payment"
                            }
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active }}
                            key={method}
                            onPress={() => {
                              gatewayPayment.clearError();
                              setGatewayAttempted(false);
                              setGatewayMethod(method);
                            }}
                            style={[
                              styles.gatewayMethodOption,
                              {
                                backgroundColor: active
                                  ? palette.surfaceContainerHigh
                                  : palette.surface,
                                borderColor: active
                                  ? palette.primary
                                  : palette.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.textButtonLabel,
                                { color: palette.onSurface },
                              ]}
                            >
                              {method === "STK"
                                ? "STK Push"
                                : "Find C2B payment"}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    {gatewayMethod === "STK" ? (
                      <>
                        <MobileField label={<Text
                          style={[
                            styles.fieldLabel,
                            { color: palette.onSurface },
                          ]}
                        >
                          Customer phone number
                        </Text>}>
<TextInput
                          accessibilityLabel="Gateway customer phone number"
                          ref={gatewayPhoneRef}
                          accessibilityHint={gatewayPhoneInvalid ? "Enter the customer phone number." : undefined}
                          inputMode="tel"
                          keyboardType="phone-pad"
                          onChangeText={setGatewayPhone}
                          placeholder="Phone number"
                          placeholderTextColor={palette.onSurfaceMuted}
                          style={[
                            styles.input,
                            {
                              backgroundColor: palette.surface,
                              borderColor: palette.border,
                              color: palette.onSurface,
                            },
                            gatewayPhoneInvalid && { borderColor: palette.error },
                          ]}
                          value={gatewayPhone}
                        />
</MobileField>
                        {gatewayPhoneInvalid && <Text accessibilityRole="alert" style={{ color: palette.error }}>Enter the customer phone number.</Text>}
                        <Pressable
                          accessibilityLabel="Send STK payment request"
                          accessibilityRole="button"
                          disabled={
                            gatewayPayment.isWorking ||
                            isGatewayVerified
                          }
                          onPress={() => void initiateStkPayment()}
                          style={[
                            styles.gatewayActionButton,
                            {
                              backgroundColor: palette.primary,
                              opacity:
                                gatewayPayment.isWorking ||
                                isGatewayVerified
                                  ? 0.5
                                  : 1,
                            },
                          ]}
                        >
                          {gatewayPayment.isWorking ? (
                            <ActivityIndicator
                              color={palette.onPrimary}
                              size="small"
                            />
                          ) : (
                            <Text
                              style={[
                                styles.submitButtonLabel,
                                { color: palette.onPrimary },
                              ]}
                            >
                              {gatewayLink
                                ? "Retry STK request"
                                : "Send STK request"}
                            </Text>
                          )}
                        </Pressable>
                      </>
                    ) : (
                      <>
                        <MobileField label={<Text
                          style={[
                            styles.fieldLabel,
                            { color: palette.onSurface },
                          ]}
                        >
                          Transaction reference or payer
                        </Text>}>
<View style={styles.c2bSearchRow}>
                          <TextInput
                            accessibilityLabel="Search C2B payments"
                            autoCapitalize="characters"
                            onChangeText={(nextQuery) => {
                              setC2bQuery(nextQuery);
                              setHasC2bSearched(false);
                            }}
                            placeholder="Search incoming payment"
                            placeholderTextColor={palette.onSurfaceMuted}
                            style={[
                              styles.input,
                              styles.c2bSearchInput,
                              {
                                backgroundColor: palette.surface,
                                borderColor: palette.border,
                                color: palette.onSurface,
                              },
                            ]}
                            value={c2bQuery}
                          />
                          <Pressable
                            accessibilityLabel="Search incoming C2B payments"
                            accessibilityRole="button"
                            disabled={
                              isC2bSearching ||
                              gatewayPayment.isWorking ||
                              c2bQuery.trim().length < 3
                            }
                            onPress={() => void searchC2BGatewayPayments()}
                            style={[
                              styles.textButton,
                              {
                                borderColor: palette.border,
                                opacity:
                                  isC2bSearching ||
                                  gatewayPayment.isWorking ||
                                  c2bQuery.trim().length < 3
                                    ? 0.5
                                    : 1,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.textButtonLabel,
                                { color: palette.onSurface },
                              ]}
                            >
                              {isC2bSearching ? "Searching…" : "Search"}
                            </Text>
                          </Pressable>
                        </View>
</MobileField>
                        {c2bResults.map((payment) => {
                          const amountMatches =
                            parsePaymentAmount(
                              paymentAmountInput,
                              currencyPrecision,
                            ) ===
                            totalToMinorUnits(
                              payment.amount,
                              currencyPrecision,
                            );
                          return (
                            <Pressable
                              accessibilityLabel={`Attach C2B payment ${payment.transaction_id}`}
                              accessibilityRole="button"
                              disabled={
                                gatewayPayment.isWorking ||
                                !amountMatches ||
                                isGatewayVerified
                              }
                              key={payment.name}
                              onPress={() =>
                                void attachC2BGatewayPayment(payment)
                              }
                              style={[
                                styles.c2bPayment,
                                {
                                  backgroundColor: palette.surface,
                                  borderColor: palette.border,
                                  opacity:
                                    gatewayPayment.isWorking ||
                                    !amountMatches ||
                                    isGatewayVerified
                                      ? 0.5
                                      : 1,
                                },
                              ]}
                            >
                              <View style={styles.gatewayHeading}>
                                <Text
                                  style={[
                                    styles.invoiceTitle,
                                    { color: palette.onSurface },
                                  ]}
                                >
                                  {payment.party_name ||
                                    payment.party_phone ||
                                    "Incoming payment"}
                                </Text>
                                <Text
                                  style={[
                                    styles.customerMeta,
                                    { color: palette.onSurfaceMuted },
                                  ]}
                                >
                                  {payment.transaction_id}
                                </Text>
                              </View>
                              <View style={styles.c2bAmount}>
                                <Text
                                  style={[
                                    styles.invoiceAmount,
                                    { color: palette.onSurface },
                                  ]}
                                >
                                  {formatPosCurrency(
                                    payment.amount,
                                    payment.currency || currency,
                                    currencyPrecision,
                                  )}
                                </Text>
                                {!amountMatches ? (
                                  <Text
                                    style={[
                                      styles.errorText,
                                      { color: palette.error },
                                    ]}
                                  >
                                    Amount does not match
                                  </Text>
                                ) : null}
                              </View>
                            </Pressable>
                          );
                        })}
                        {hasC2bSearched &&
                        !isC2bSearching &&
                        !c2bResults.length ? (
                          <Text
                            style={[
                              styles.stateText,
                              { color: palette.onSurfaceMuted },
                            ]}
                          >
                            No verified incoming payments found.
                          </Text>
                        ) : null}
                      </>
                    )}
                  </>
                )}
                {gatewayPayment.error ? (
                  <Text
                    accessibilityRole="alert"
                    style={[styles.errorText, { color: palette.error }]}
                  >
                    {gatewayPayment.error}
                  </Text>
                ) : null}
                {gatewayLink ? (
                  <View style={styles.gatewayActions}>
                    <Pressable
                      accessibilityLabel="Check gateway payment status"
                      accessibilityRole="button"
                      disabled={gatewayPayment.isWorking}
                      onPress={() => void refreshGatewayPayment()}
                      style={[
                        styles.textButton,
                        { borderColor: palette.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.textButtonLabel,
                          { color: palette.onSurface },
                        ]}
                      >
                        Check status
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Cancel gateway payment"
                      accessibilityRole="button"
                      disabled={gatewayPayment.isWorking || isGatewayVerified}
                      onPress={() => void cancelGatewayPayment()}
                      style={[
                        styles.textButton,
                        { borderColor: palette.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.textButtonLabel,
                          { color: palette.onSurface },
                        ]}
                      >
                        Cancel payment
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
                {isGatewayVerified && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setGatewayVisible(false)}
                    style={[
                      styles.submitButton,
                      { backgroundColor: palette.primary },
                    ]}
                  >
                    <Text style={{ color: palette.onPrimary }}>
                      Back to payment
                    </Text>
                  </Pressable>
                )}
              </GatewayDialogFrame>
            </>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: remarksOpen }}
            onPress={() => setRemarksOpen(!remarksOpen)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: palette.onSurface }}>Add remarks</Text>
          </Pressable>
          <View style={!remarksOpen ? { display: "none" } : undefined}>
            <TextInput
              accessibilityLabel="Payment remarks"
              multiline
              onChangeText={setRemarks}
              placeholder="Optional payment note"
              placeholderTextColor={palette.onSurfaceMuted}
              style={[
                styles.remarksInput,
                {
                  backgroundColor: palette.surfaceContainer,
                  borderColor: palette.border,
                  color: palette.onSurface,
                },
              ]}
              value={remarks}
            />
          </View>
          {validationError ? (
            <Text
              accessibilityRole="alert"
              style={[styles.errorText, { color: palette.error }]}
            >
              {validationError}
            </Text>
          ) : null}
          <Pressable
            accessibilityLabel="Submit customer payment"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSubmit }}
            disabled={!canSubmit}
            onPress={() => void submitPayment()}
            style={[
              styles.submitButton,
              {
                backgroundColor: palette.primary,
                opacity: canSubmit ? 1 : 0.5,
              },
            ]}
          >
            <Text
              style={[styles.submitButtonLabel, { color: palette.onPrimary }]}
            >
              {receivePayment.isSubmitting
                ? "Receiving payment…"
                : "Receive"}
            </Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

function ReconcilePaymentContext({
  onReviewReady,
  currency,
  currencyPrecision,
  posProfile,
  customerComboRef,
}: {
  onReviewReady: () => void;
  currency: string;
  currencyPrecision: number;
  posProfile?: string;
  customerComboRef: RefObject<PosCustomerComboBoxHandle | null>;
}) {
  const toast = useToast();
  const { width } = useWindowDimensions();
  const palette = useSellingPalette();
  const [selectedCustomer, setSelectedCustomer] =
    useState<PosCustomerSearchResult | null>(null);
  const [selectedPayments, setSelectedPayments] = useState<string[]>([]);
  const [selectedInvoices, setSelectedInvoices] = useState<string[]>([]);
  const [expandedLists, setExpandedLists] = useState({ payments: true, invoices: true });
  const [allocationPreview, setAllocationPreview] = useState<
    PosPaymentReconciliationAllocation[]
  >([]);
  const selectionVersion = useRef(0);
  const allocation = usePosPaymentReconciliationAllocation();
  const reconciliation = usePosPaymentReconciliation();
  const candidates = usePosPaymentReconciliationCandidates(
    selectedCustomer?.customer || "",
    posProfile,
  );
  useEffect(() => {
    const message = candidates.error;
    if (message) {
      toast.error(message, {
        title: "Could not load reconciliation data",
        dedupeKey: `reconciliation-data-error:${message}`,
      });
    }
  }, [candidates.error, toast]);
  useEffect(() => {
    const message = allocation.error || reconciliation.error;
    if (message) {
      toast.error(message, {
        dedupeKey: `reconciliation-error:${message}`,
        title: "Reconciliation failed",
      });
    }
  }, [allocation.error, reconciliation.error, toast]);

  function resetSelections() {
    setExpandedLists({ payments: true, invoices: true });
    selectionVersion.current++;
    setSelectedPayments([]);
    setSelectedInvoices([]);
    setAllocationPreview([]);
    allocation.clearError();
    reconciliation.clearError();
  }

  function selectCustomer(customer: PosCustomerSearchResult) {
    setSelectedCustomer(customer);
    resetSelections();
  }

  function selectMatches(names: string[], invoices: boolean) {
    selectionVersion.current++;
    setAllocationPreview([]);
    allocation.clearError();
    reconciliation.clearError();
    (invoices ? setSelectedInvoices : setSelectedPayments)((current) => {
      const matches = new Set(names);
      return names.every((name) => current.includes(name))
        ? current.filter((name) => !matches.has(name))
        : [...new Set([...current, ...names])];
    });
  }

  const canAllocate = Boolean(
    !allocation.isAllocating &&
    !reconciliation.isReconciling &&
    posProfile &&
    selectedCustomer &&
    selectedPayments.length &&
    selectedInvoices.length,
  );
  const canReconcile = Boolean(
    !reconciliation.isReconciling &&
    selectedCustomer &&
    posProfile &&
    selectedPayments.length &&
    selectedInvoices.length &&
    allocationPreview.length,
  );

  async function requestAllocationPreview() {
    if (!selectedCustomer || !posProfile) return;
    reconciliation.clearError();
    const version = selectionVersion.current;
    const preview = await allocation.allocate({
      customer: selectedCustomer.customer,
      invoices: selectedInvoices,
      paymentEntries: selectedPayments,
      posProfile,
    });
    if (preview && selectionVersion.current === version) {
      setAllocationPreview(preview);
      if (preview.length) {
        onReviewReady();
        setExpandedLists({ payments: false, invoices: false });
      }
    }
  }

  async function submitReconciliation() {
    if (!selectedCustomer || !posProfile || !allocationPreview.length) return;
    const result = await reconciliation.reconcile({
      customer: selectedCustomer.customer,
      invoices: selectedInvoices,
      paymentEntries: selectedPayments,
      posProfile,
    });
    if (!result) return;

    setExpandedLists({ payments: true, invoices: true });
    setSelectedPayments([]);
    setSelectedInvoices([]);
    setAllocationPreview([]);
    allocation.clearError();
    toast.success(
      `Reconciled ${formatPosCurrency(
        result.allocated_amount,
        currency,
        currencyPrecision,
      )} successfully.`,
      { title: "Payments reconciled" },
    );
    candidates.reload();
  }

  return (
    <View
      style={[
        styles.receiveCard,
        { backgroundColor: palette.surface, borderColor: palette.border },
        width < 768 && { padding: 0 },
      ]}
    >
      {width >= 768 && <Text style={[styles.sectionTitle, { color: palette.onSurface }]}>
        Reconcile payments
      </Text>}
      <PosCustomerComboBox
        accessibilityLabel="Search reconciliation customers"
        allowCustomerCreation={false}
        floatingOptions
        selectedCustomer={selectedCustomer}
        disabled={reconciliation.isReconciling}
        onSelect={selectCustomer}
        optionAccessibilityPrefix="Select reconciliation customer"
        placeholder="Search customer, phone, or email"
        posProfile={posProfile}
        ref={customerComboRef}
      />

      {selectedCustomer ? (
        <>
          {candidates.isLoading ? (
            <View style={styles.reconciliationLoading}>
              <ActivityIndicator color={palette.primary} size="small" />
              <Text
                style={[styles.stateText, { color: palette.onSurfaceMuted }]}
              >
                Loading reconciliation candidates…
              </Text>
            </View>
          ) : null}
          {candidates.error ? (
            <Text
              accessibilityRole="alert"
              style={[styles.errorText, { color: palette.error }]}
            >
              {candidates.error}
            </Text>
          ) : null}
          {!candidates.isLoading && !candidates.error ? (
            <View
              style={[
                styles.reconciliationLists,
                width >= 900 && {
                  flexDirection: "row",
                  alignItems: "flex-start",
                },
              ]}
            >
              <ReconciliationCandidateList
                candidates={candidates.data?.payments || []}
                currency={currency}
                currencyPrecision={currencyPrecision}
                emptyMessage="No unallocated payments for this customer."
                onToggle={(names) => selectMatches(names, false)}
                disabled={reconciliation.isReconciling}
                key={selectedCustomer.customer + ":payments"}
                selectedNames={selectedPayments}
                title="Unallocated payments"
                expanded={expandedLists.payments}
                onToggleExpanded={() => setExpandedLists((current) => ({ ...current, payments: !current.payments }))}
              />
              <ReconciliationCandidateList
                candidates={candidates.data?.invoices || []}
                currency={currency}
                currencyPrecision={currencyPrecision}
                emptyMessage="No outstanding invoices for this customer."
                onToggle={(names) => selectMatches(names, true)}
                disabled={reconciliation.isReconciling}
                key={selectedCustomer.customer + ":invoices"}
                outstanding
                selectedNames={selectedInvoices}
                title="Outstanding invoices"
                expanded={expandedLists.invoices}
                onToggleExpanded={() => setExpandedLists((current) => ({ ...current, invoices: !current.invoices }))}
              />
            </View>
          ) : null}
          {!candidates.isLoading && !candidates.error ? (
            <>
              {!allocationPreview.length && <Pressable
                accessibilityLabel="Allocate"
                accessibilityRole="button"
                accessibilityState={{ disabled: !canAllocate }}
                disabled={!canAllocate}
                onPress={() => void requestAllocationPreview()}
                style={[
                  styles.allocateButton,
                  {
                    backgroundColor: palette.primary,
                    opacity: canAllocate ? 1 : 0.5,
                  },
                ]}
              >
                {allocation.isAllocating ? (
                  <ActivityIndicator color={palette.onPrimary} size="small" />
                ) : (
                  <Text
                    style={[
                      styles.submitButtonLabel,
                      { color: palette.onPrimary },
                    ]}
                  >
                    Allocate
                  </Text>
                )}
              </Pressable>}
              {allocationPreview.length ? (
                <>
                  <AllocationPreview
                    disabled={reconciliation.isReconciling}
                    onChangeSelection={() => {
                      selectionVersion.current++;
                      setAllocationPreview([]);
                      setExpandedLists({ payments: true, invoices: true });
                    }}
                    selectedPaymentAmount={(candidates.data?.payments || [])
                      .filter((row) => selectedPayments.includes(row.name))
                      .reduce((sum, row) => sum + row.amount, 0)}
                    selectedInvoiceAmount={(candidates.data?.invoices || [])
                      .filter((row) => selectedInvoices.includes(row.name))
                      .reduce(
                        (sum, row) => sum + (row.outstanding_amount || 0),
                        0,
                      )}
                    invoices={candidates.data?.invoices ?? []}
                    allocations={allocationPreview}
                    currency={currency}
                    currencyPrecision={currencyPrecision}
                  />
                  <Pressable
                    accessibilityLabel="Reconcile selected payments"
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canReconcile }}
                    disabled={!canReconcile}
                    onPress={() => void submitReconciliation()}
                    style={[
                      styles.allocateButton,
                      {
                        backgroundColor: palette.primary,
                        opacity: canReconcile ? 1 : 0.5,
                      },
                    ]}
                  >
                    {reconciliation.isReconciling ? (
                      <ActivityIndicator
                        color={palette.onPrimary}
                        size="small"
                      />
                    ) : (
                      <Text
                        style={[
                          styles.submitButtonLabel,
                          { color: palette.onPrimary },
                        ]}
                      >
                        Reconcile{" "}
                        {formatPosCurrency(
                          allocationPreview.reduce(
                            (sum, row) => sum + row.allocated_amount,
                            0,
                          ),
                          currency,
                          currencyPrecision,
                        )}
                      </Text>
                    )}
                  </Pressable>
                </>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function AllocationPreview({
  disabled,
  onChangeSelection,
  invoices,
  selectedPaymentAmount,
  selectedInvoiceAmount,
  allocations,
  currency,
  currencyPrecision,
}: {
  disabled: boolean;
  onChangeSelection: () => void;
  invoices: PosPaymentReconciliationCandidate[];
  selectedPaymentAmount: number;
  selectedInvoiceAmount: number;
  allocations: PosPaymentReconciliationAllocation[];
  currency: string;
  currencyPrecision: number;
}) {
  const palette = useSellingPalette();
  const [showBalances, setShowBalances] = useState(false);
  const allocated = allocations.reduce(
    (sum, row) => sum + row.allocated_amount,
    0,
  );

  const outstandingText = (row: PosPaymentReconciliationAllocation) => {
    const amount =
      row.outstanding_amount ??
      invoices.find((invoice) => invoice.name === row.invoice)
        ?.outstanding_amount;
    return amount == null
      ? "—"
      : formatPosCurrency(amount, row.currency || currency, currencyPrecision);
  };
  return (
    <View
      style={[
        styles.allocationPreview,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
        },
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
        <Text style={[styles.reconciliationListTitle, { color: palette.onSurface, fontSize: 14, flex: 1 }]}>Review allocation</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Change selection" disabled={disabled} onPress={onChangeSelection} style={{ minHeight: 44, minWidth: 44, flexDirection: "row", gap: spacing.xs, alignItems: "center", justifyContent: "center" }}>
          <MaterialCommunityIcons name="pencil-outline" size={16} color={palette.primary} />
          <Text style={{ color: palette.primary, fontSize: 12 }}>Edit</Text>
        </Pressable>
      </View>
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator accessibilityLabel="Allocation details" style={{ flexGrow: 0 }}>
          <View>
            <View style={{ flexDirection: "row" }}>
              {[
                "Payment",
                "Invoice",
                "Allocated",
              ].map((label, i) => (
                <Text
                  key={label}
                  variant="labelMedium"
                  style={{
                    width: i < 2 ? 200 : 140,
                    textAlign: i < 2 ? "left" : "right",
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    color: palette.onSurfaceMuted,
                  }}
                >
                  {label}
                </Text>
              ))}
            </View>
            {allocations.map((row, i) => {
              return (
                <View
                  key={i}
                  style={{
                    flexDirection: "row",
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderColor: palette.border,
                  }}
                >
                  {[
                    row.payment_entry,
                    row.invoice,
                    formatPosCurrency(
                      row.allocated_amount,
                      row.currency || currency,
                      currencyPrecision,
                    ),
                  ].map((value, col) => (
                    <Text
                      key={col}
                      style={{
                        width: col < 2 ? 200 : 140,
                        textAlign: col < 2 ? "left" : "right",
                        paddingHorizontal: 12,
                        paddingVertical: 12,
                        fontSize: 14,
                        fontVariant: ["tabular-nums"],
                        color: palette.onSurface,
                      }}
                    >
                      {value}
                    </Text>
                  ))}
                </View>
              );
            })}
          </View>
        </ScrollView>
      <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.border }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Balance details" accessibilityState={{ expanded: showBalances }} onPress={() => setShowBalances(!showBalances)} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
          <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>Balance details</Text>
          <MaterialCommunityIcons name={showBalances ? "chevron-up" : "chevron-down"} size={18} color={palette.onSurfaceMuted} />
        </Pressable>
        {showBalances && <View style={{ gap: spacing.sm, paddingBottom: spacing.sm }}>
          {[
            ["Unallocated after", Math.max(0, selectedPaymentAmount - allocated)],
            ["Outstanding after", Math.max(0, selectedInvoiceAmount - allocated)],
          ].map(([label, value]) => (
            <View key={String(label)} style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: spacing.sm }}>
              <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>{label}</Text>
              <Text style={{ color: palette.onSurface, fontSize: 13, fontVariant: ["tabular-nums"] }}>{formatPosCurrency(Number(value), currency, currencyPrecision)}</Text>
            </View>
          ))}
          {[...new Map(allocations.map(row => [row.invoice, row])).values()].map(row => (
            <View key={row.invoice} style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: spacing.sm }}>
              <Text style={{ color: palette.onSurfaceMuted, fontSize: 12, flexShrink: 1 }}>{row.invoice} · Outstanding</Text>
              <Text style={{ color: palette.onSurface, fontSize: 13, fontVariant: ["tabular-nums"] }}>{outstandingText(row)}</Text>
            </View>
          ))}
        </View>}
      </View>
    </View>
  );
}

function ReconciliationCandidateList({
  expanded,
  onToggleExpanded,
  candidates,
  currency,
  currencyPrecision,
  emptyMessage,
  onToggle,
  disabled,
  outstanding = false,
  selectedNames,
  title,
}: {
  expanded: boolean;
  onToggleExpanded: () => void;
  candidates: PosPaymentReconciliationCandidate[];
  currency: string;
  currencyPrecision: number;
  emptyMessage: string;
  onToggle: (names: string[]) => void;
  disabled: boolean;
  outstanding?: boolean;
  selectedNames: string[];
  title: string;
}) {
  const palette = useSellingPalette();
  const { width } = useWindowDimensions();
  const selectedAmount = candidates
    .filter((row) => selectedNames.includes(row.name))
    .reduce(
      (sum, row) =>
        sum + (outstanding ? row.outstanding_amount || 0 : row.amount),
      0,
    );

  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState({ search: "", fromDate: "", toDate: "" });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [datePicker, setDatePicker] = useState<"from" | "to" | null>(null);
  const filterCount = Number(Boolean(applied.search.trim())) + Number(Boolean(applied.fromDate || applied.toDate));
  const invalidDates = Boolean(fromDate && toDate && fromDate > toDate);
  const matches = candidates.filter((row) => {
    const date = row.posting_date?.slice(0, 10);
    const term = applied.search.trim().toLowerCase();
    return (row.name.toLowerCase().includes(term) || (!outstanding && (row.reference_no || "").toLowerCase().includes(term)))
      && (!applied.fromDate || Boolean(date && date >= applied.fromDate))
      && (!applied.toDate || Boolean(date && date <= applied.toDate));
  });
  const checked = matches.filter((row) =>
    selectedNames.includes(row.name),
  ).length;
  const label = outstanding ? "invoices" : "payments";
  return (
    <View
      style={[
        styles.reconciliationList,
        { flex: width >= 900 ? 1 : undefined, minWidth: 0 },
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
        },
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded }}
        onPress={onToggleExpanded}
        style={{ flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={[styles.reconciliationListTitle, { color: palette.onSurface, fontSize: width < 768 ? 14 : 16 }]}
        >
          {title}
        </Text>
        <Text
          style={{
            color: palette.onSurfaceMuted,
            fontVariant: ["tabular-nums"],
            fontSize: 12,
          }}
        >
          {selectedNames.length} selected ·{" "}
          {formatPosCurrency(selectedAmount, currency, currencyPrecision)}
        </Text>
        </View>
        <MaterialCommunityIcons name={expanded ? "chevron-up" : "chevron-down"} size={20} color={palette.onSurfaceMuted} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Filter ${label}`} accessibilityState={{ expanded: filtersOpen }} onPress={() => { setSearch(applied.search); setFromDate(applied.fromDate); setToDate(applied.toDate); setFiltersOpen(true); }}
        style={{ minHeight: 44, minWidth: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, borderWidth: 1, borderRadius: radii.md, borderColor: filterCount ? palette.primary : palette.border }}>
        <MaterialCommunityIcons name="tune" size={20} color={filterCount ? palette.primary : palette.onSurfaceMuted} />
        {filterCount > 0 && <Text style={{ color: palette.primary, fontSize: 12 }}>{filterCount}</Text>}
      </Pressable>
      </View>
      <Sheet visible={filtersOpen} title={`Filter ${label}`} onClose={() => { setFiltersOpen(false); setDatePicker(null); }}
        footer={<Pressable accessibilityRole="button" disabled={invalidDates} onPress={() => { setApplied({ search, fromDate, toDate }); setFiltersOpen(false); }} style={[styles.submitButton, { flex: 1, backgroundColor: palette.primary, opacity: invalidDates ? 0.5 : 1 }]}><Text style={{ color: palette.onPrimary }}>Apply</Text></Pressable>}>
        <OutlinedTextInput mode="outlined" label={outstanding ? "Invoice no." : "Reference/cheque no."} accessibilityLabel={`Search ${label}`} placeholder={outstanding ? "Invoice no." : "Payment no. or reference/cheque no."} value={search} onChangeText={setSearch}
          textColor={palette.onSurface} outlineColor={palette.border} activeOutlineColor={palette.primary} style={{ backgroundColor: palette.surface }} />
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          {(["from", "to"] as const).map(kind => (
            <Pressable key={kind} accessibilityRole="button" accessibilityLabel={`${kind === "from" ? "From" : "To"} date for ${label}`} onPress={() => setDatePicker(kind)}
              style={{ flex: 1, minHeight: 52, borderWidth: 1, borderRadius: radii.md, borderColor: palette.border, padding: spacing.sm, gap: spacing.xs }}>
              <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>{kind === "from" ? "From date" : "To date"}</Text>
              <Text style={{ color: palette.onSurface }}>{(kind === "from" ? fromDate : toDate) ? formatDate(kind === "from" ? fromDate : toDate) : "Any date"}</Text>
            </Pressable>
          ))}
        </View>
        {datePicker && <DateTimePicker testID="reconciliation-filter-date" mode="date" value={(datePicker === "from" ? fromDate : toDate) ? dateFromInput(datePicker === "from" ? fromDate : toDate) : new Date()}
          minimumDate={datePicker === "to" && fromDate ? dateFromInput(fromDate) : undefined}
          maximumDate={datePicker === "from" && toDate ? dateFromInput(toDate) : undefined}
          onDismiss={() => setDatePicker(null)}
          onValueChange={(_event, date) => { if (date) (datePicker === "from" ? setFromDate : setToDate)(dateInputValue(date)); setDatePicker(null); }} />}
        {invalidDates && <Text accessibilityRole="alert" style={{ color: palette.error }}>From date must be on or before To date.</Text>}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
          <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>{matches.length} matching {label}</Text>
          <Pressable accessibilityRole="button" onPress={() => { setSearch(""); setFromDate(""); setToDate(""); }} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: palette.primary }}>Clear</Text></Pressable>
        </View>
      </Sheet>
      <View style={!expanded ? { display: "none" } : undefined}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`Select all matching ${label}`}
          accessibilityState={{
            checked:
              checked > 0 && checked === matches.length
                ? true
                : checked
                  ? "mixed"
                  : false,
          }}
          disabled={disabled || !matches.length}
          onPress={() => onToggle(matches.map((row) => row.name))}
          style={{
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          <MaterialCommunityIcons
            size={22}
            color={palette.primary}
            name={
              checked && checked === matches.length
                ? "checkbox-marked"
                : checked
                  ? "minus-box"
                  : "checkbox-blank-outline"
            }
          />
          <Text style={{ flex: 1, color: palette.onSurfaceMuted, fontSize: 12 }}>Select</Text>
        </Pressable>
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{maxHeight: width < 768 ? 240 : 320}}>
        {matches.length ? (
          matches.map((candidate) => {
            const selected = selectedNames.includes(candidate.name);
            const amount = outstanding
              ? candidate.outstanding_amount || 0
              : candidate.amount;
            return (
              <Pressable
                accessibilityLabel={`Select ${outstanding ? "invoice" : "payment"} ${candidate.name}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                key={candidate.name}
                disabled={disabled}
                onPress={() => onToggle([candidate.name])}
                style={[
                  styles.reconciliationRow,
                  {
                    backgroundColor: selected
                      ? palette.surfaceContainerHigh
                      : undefined,
                    borderColor: selected
                      ? palette.primary
                      : palette.borderSubtle,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  color={selected ? palette.primary : palette.onSurfaceMuted}
                  name={selected ? "checkbox-marked" : "checkbox-blank-outline"}
                  size={22}
                />
                <View style={styles.reconciliationRowDetails}>
                  <Text
                    style={[styles.invoiceTitle, { color: palette.onSurface }]}
                  >
                    {candidate.name}
                  </Text>
                  {!outstanding && candidate.reference_no && <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>Ref: {candidate.reference_no}</Text>}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 4 }}>
                  <Text
                    style={[
                      styles.customerMeta,
                      { color: palette.onSurfaceMuted },
                    ]}
                  >
                    {formatDate(candidate.posting_date)}
                  </Text>
                <Text
                  style={[styles.invoiceAmount, { color: palette.onSurface, fontVariant: ["tabular-nums"], fontSize: 13, flexShrink: 1 }]}
                >
                  {formatPosCurrency(
                    amount,
                    candidate.currency || currency,
                    currencyPrecision,
                  )}
                </Text>
                  </View>
                </View>
              </Pressable>
            );
          })
        ) : (
          <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
            {candidates.length ? "No matches." : emptyMessage}
          </Text>
        )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  allocateButton: {
    alignItems: "center",
    borderRadius: radii.md,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: spacing.md,
  },
  allocationPreview: {
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.sm,
  },
  allocationPreviewAmount: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
    textAlign: "center",
  },
  allocationPreviewRow: {
    alignItems: "center",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  content: { flexGrow: 1, gap: spacing.lg, padding: spacing.md },
  customerMeta: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.compact,
  },
  customerName: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.compact,
  },
  customerSummary: { flex: 1, gap: 2 },
  c2bAmount: { alignItems: "flex-end", gap: 2 },
  c2bPayment: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    padding: spacing.sm,
  },
  c2bSearchInput: { flex: 1 },
  c2bSearchRow: { alignItems: "center", flexDirection: "row", gap: spacing.sm },
  datePickerButton: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    minHeight: 46,
    paddingHorizontal: spacing.sm,
  },
  datePickerButtonLabel: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
  },
  description: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  emptyState: {
    flex: 1,
    gap: spacing.xs,
    justifyContent: "center",
    padding: spacing.xl,
  },
  errorText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.body,
  },
  backButton: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 36,
    paddingHorizontal: spacing.sm,
  },
  backButtonLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  header: { flex: 1, gap: 2 },
  headerRow: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing.sm,
  },
  historyAmount: { flex: 1, gap: 2 },
  historyAssociatedRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
  },
  historyAssociatedRows: {
    borderTopWidth: 1,
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  historyAmounts: { flexDirection: "row", gap: spacing.sm },
  historyDetail: { flex: 1, gap: 2 },
  historyDetailLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  historyDetails: { flexDirection: "row", gap: spacing.sm },
  historyDateButton: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  historyDateButtonLabel: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
  },
  historyDateFilters: { flexDirection: "row", gap: spacing.sm },
  historyFilters: {
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.sm,
  },
  historyPickerHandle: {
    alignSelf: "center",
    borderRadius: radii.pill,
    height: 4,
    width: 42,
  },
  historyPickerOption: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 46,
    paddingHorizontal: spacing.sm,
  },
  historyPickerScrim: { flex: 1, justifyContent: "flex-end" },
  historyPickerSheet: {
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  historyRecordLink: { gap: 2 },
  historyRecordLinkButton: {
    alignItems: "center",
    alignSelf: "flex-start",
    flexDirection: "row",
    gap: 4,
  },
  historyRecordLinkLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  historyHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
  },
  historyStatus: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  historyShiftClosed: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  fieldLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
    marginTop: spacing.xs,
  },
  gatewayActionButton: {
    alignItems: "center",
    borderRadius: radii.md,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  gatewayActions: { flexDirection: "row", gap: spacing.sm },
  gatewayHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
  },
  gatewayHeading: { flex: 1, gap: 2 },
  gatewayMethodOption: {
    borderRadius: radii.md,
    borderWidth: 1,
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  gatewayMethodOptions: { flexDirection: "row", gap: spacing.sm },
  gatewayPanel: {
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.sm,
  },
  gatewayStatus: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  input: {
    borderRadius: radii.md,
    borderWidth: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    minHeight: 46,
    paddingHorizontal: spacing.sm,
  },
  invoiceAmount: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  invoiceOption: {
    borderRadius: radii.md,
    borderWidth: 1,
    gap: 2,
    padding: spacing.sm,
  },
  invoiceOptions: { gap: spacing.sm },
  invoiceRow: { alignItems: "center", flexDirection: "row", gap: spacing.sm },
  invoiceTitle: {
    flex: 1,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  notice: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.sm,
  },
  noticeText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.compact,
  },
  paymentModeOption: {
    borderRadius: radii.md,
    borderWidth: 1,
    gap: 2,
    minWidth: 108,
    padding: spacing.sm,
  },
  paymentModeOptions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  paymentHistoryList: { gap: spacing.sm },
  paymentHistoryRow: {
    gap: spacing.sm,
    padding: spacing.sm,
  },
  placeholder: {
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.xs,
    padding: spacing.lg,
  },
  placeholderTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 18,
  },
  receiveCard: {
    gap: spacing.sm,
    padding: spacing.md,
  },
  reconciliationList: {
    gap: spacing.xs,
  },
  reconciliationListTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  reconciliationLists: { gap: spacing.md },
  reconciliationLoading: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
  },
  reconciliationRow: {
    alignItems: "center",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    minHeight: 44,
    paddingVertical: spacing.sm,
  },
  reconciliationRowDetails: { flex: 1, minWidth: 0, gap: 2 },
  remarksInput: {
    borderRadius: radii.md,
    borderWidth: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    minHeight: 88,
    padding: spacing.sm,
    textAlignVertical: "top",
  },
  sectionTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 18,
  },
  selectedCustomer: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.sm,
  },
  stateText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.compact,
  },
  submitButton: {
    alignItems: "center",
    borderRadius: radii.md,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: spacing.md,
  },
  submitButtonLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  successText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.body,
  },
  tab: {
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  tabLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  tabs: { flexDirection: "row", borderBottomWidth: 1 },
  textButton: {
    borderRadius: radii.md,
    borderWidth: 1,
    minHeight: 34,
    paddingHorizontal: spacing.sm,
    justifyContent: "center",
  },
  textButtonLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  title: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 16,
    lineHeight: typography.lineHeight.body,
  },
});
