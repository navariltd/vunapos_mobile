import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useEffect, useState } from "react";
import { Text } from "react-native-paper";

import { getPosStatusPresentation } from "../status";
import { usePosBootstrap } from "@/features/pos/hooks/usePosBootstrap";
import { CustomerAddressBook } from "../components/CustomerAddressBook";
import { useToast } from "@/components/feedback/ToastProvider";
import { usePosCustomerDetails } from "@/features/pos/hooks/usePosCustomerDetails";
import { formatPosCurrency } from "@/features/pos/currency";
import {
  PosInvoiceStatus,
  PosCustomerAddress,
  PosCustomerInvoice,
  PosCustomerPayment,
  PosSaleCustomer,
} from "@/features/pos/types";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

type PosCustomerDetailsScreenProps = {
  customer: string;
  onBack: () => void;
  onOpenInvoice?: (invoice: PosCustomerInvoice) => void;
  onOpenPaymentEntry?: (payment: PosCustomerPayment) => void;
  onReceivePayment?: (customer: PosSaleCustomer) => void;
  onStartSale?: (customer: PosSaleCustomer) => void;
};

function formatAddress(address?: PosCustomerAddress | null) {
  if (!address) return null;

  return (
    [
      address.address_line1,
      address.address_line2,
      address.city,
      address.state,
      address.country,
      address.pincode,
    ]
      .filter(Boolean)
      .join(", ") || null
  );
}

function formatDateTime(value: string) {
  const [date, time] = value.split(" ");
  const [year, month, day] = date.split("-");
  const formattedDate = year && month && day ? `${day}/${month}/${year}` : date;
  const formattedTime = time?.split(".")[0];
  return formattedTime ? `${formattedDate} ${formattedTime}` : formattedDate;
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  const [year, month, day] = value.split(" ")[0].split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function DetailCard({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  const palette = useSellingPalette();

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{(title === "Contact information" || title === "Recent invoices" || title === "Recent payments") && <MaterialCommunityIcons name={title === "Contact information" ? "account-outline" : title === "Recent payments" ? "credit-card-outline" : "receipt-text-outline"} size={16} color={palette.onSurface} />}<Text style={[styles.cardTitle, { color: palette.onSurface }]}>{title}</Text></View>
      {children}
    </View>
  );
}

function RecordHead({ labels, amounts }: { labels: string[]; amounts: number[] }) {
  const palette = useSellingPalette();
  return <View style={{ flexDirection: "row", gap: spacing.sm, paddingVertical: 8 }}>{labels.map((label, index) => <Text key={label} style={{ flex: index === 0 ? 1.5 : 1, fontSize: 12, color: palette.onSurfaceMuted, textAlign: amounts.includes(index) ? "right" : "left" }}>{label}</Text>)}</View>;
}

function SummaryValue({
  label,
  value,
  sub,
  prominent = false,
}: {
  label: string;
  value: string;
  sub?: string | null;
  prominent?: boolean;
}) {
  const palette = useSellingPalette();

  return (
    <View
      style={styles.summaryValue}
    >
      <Text style={[styles.summaryLabel, { color: palette.onSurfaceMuted }]}>
        {label}
      </Text>
      <Text
        style={[styles.summaryText, { color: palette.onSurface }, prominent && { fontSize: 24 }]}
      >
        {value}
      </Text>
      {sub ? (
        <Text
            style={[styles.summarySubtext, { color: palette.onSurfaceMuted }]}
        >
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

function CustomerInvoiceRow({
  currency,
  currencyPrecision,
  invoice,
  onPress,
}: {
  currency: string;
  currencyPrecision: number;
  invoice: PosCustomerInvoice;
  onPress?: () => void;
}) {
  const palette = useSellingPalette();
  const { width } = useWindowDimensions();
  const status = invoice.status || "Unknown";
  const { tone } = getPosStatusPresentation({ status: status as PosInvoiceStatus });
  const statusColor = tone === "success" ? palette.success : tone === "error" ? palette.error : tone === "warning" ? palette.warning : palette.onSurfaceMuted;
  const formatCurrency = (amount: number, amountCurrency = currency) =>
    formatPosCurrency(amount, amountCurrency, currencyPrecision);

  if (width >= 768) return <Pressable accessibilityRole="button" accessibilityLabel={`Open customer invoice ${invoice.name}`} disabled={!onPress} onPress={onPress} style={[styles.invoiceRow, { flexDirection: "row", borderColor: palette.borderSubtle }]}>
    {[invoice.name, formatDate(invoice.posting_date), formatCurrency(invoice.grand_total, invoice.currency || currency), formatCurrency(invoice.outstanding_amount, invoice.currency || currency), status].map((value, index) => <Text key={index} style={{ flex: index === 0 ? 1.5 : 1, color: index === 0 && onPress ? palette.primary : palette.onSurface, fontSize: 13, fontVariant: ["tabular-nums"], textAlign: index === 2 || index === 3 ? "right" : "left" }}>{value}</Text>)}
  </Pressable>;
  return (
    <Pressable
      accessibilityLabel={`Open customer invoice ${invoice.name}`}
      accessibilityRole="button"
      disabled={!onPress}
      onPress={onPress}
      style={[
        styles.invoiceRow,
        {
          backgroundColor: palette.surface,
          borderColor: palette.borderSubtle,
        },
      ]}
    >
      <View style={styles.invoiceRowHeader}>
        <View style={styles.invoiceIdentity}>
          <Text style={[styles.invoiceName, { color: palette.onSurface }]}>
            {invoice.name}
          </Text>
          <Text style={[styles.invoiceDate, { color: palette.onSurfaceMuted }]}>
            {formatDate(invoice.posting_date)}
          </Text>
        </View>
        <View style={{ maxWidth: "50%", alignItems: "flex-end", gap: 4 }}>
          <Text style={[styles.invoiceAmountValue, { color: palette.onSurface }]}>{formatCurrency(invoice.grand_total, invoice.currency || currency)}</Text>
          <Text style={[styles.invoiceStatus, { color: statusColor, backgroundColor: tone === "success" ? palette.surfaceContainer : tone === "error" ? palette.errorSurface : tone === "warning" ? palette.warningSurface : palette.surfaceContainer, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 2 }]}>{status}</Text>
        </View>
      </View>
      {invoice.outstanding_amount !== 0 && <Text style={[styles.invoiceDate, { color: palette.onSurfaceMuted, textAlign: "right", fontVariant: ["tabular-nums"] }]}>Outstanding {formatCurrency(invoice.outstanding_amount, invoice.currency || currency)}</Text>}
    </Pressable>
  );
}

function CustomerPaymentRow({
  currency,
  currencyPrecision,
  onPress,
  payment,
}: {
  currency: string;
  currencyPrecision: number;
  onPress?: () => void;
  payment: PosCustomerPayment;
}) {
  const palette = useSellingPalette();
  const { width } = useWindowDimensions();
  const formatCurrency = (amount: number) =>
    formatPosCurrency(amount, currency, currencyPrecision);

  if (width >= 768) return <Pressable accessibilityRole="button" accessibilityLabel={`Open customer payment ${payment.name}`} disabled={!onPress} onPress={onPress} style={[styles.invoiceRow, { flexDirection: "row", borderColor: palette.borderSubtle }]}>
    {[payment.name, formatDate(payment.posting_date), payment.mode_of_payment || "Unspecified", formatCurrency(payment.received_amount), formatCurrency(payment.unallocated_amount)].map((value, index) => <Text key={index} style={{ flex: index === 0 ? 1.5 : 1, color: index === 0 && onPress ? palette.primary : palette.onSurface, fontSize: 13, fontVariant: ["tabular-nums"], textAlign: index >= 3 ? "right" : "left" }}>{value}</Text>)}
  </Pressable>;
  return (
    <Pressable
      accessibilityLabel={`Open customer payment ${payment.name}`}
      accessibilityRole="button"
      disabled={!onPress}
      onPress={onPress}
      style={[
        styles.invoiceRow,
        {
          backgroundColor: palette.surface,
          borderColor: palette.borderSubtle,
        },
      ]}
    >
      <View style={styles.invoiceRowHeader}>
        <View style={styles.invoiceIdentity}>
          <Text style={[styles.invoiceName, { color: palette.onSurface }]}>
            {payment.name}
          </Text>
          <Text style={[styles.invoiceDate, { color: palette.onSurfaceMuted }]}>
            {formatDate(payment.posting_date)} · {payment.mode_of_payment || "Unspecified"}
          </Text>
        </View>
        <View style={{ maxWidth: "50%", alignItems: "flex-end", gap: 4 }}>
          <Text style={[styles.invoiceAmountValue, { color: palette.onSurface }]}>{formatCurrency(payment.received_amount)}</Text>
          <Text style={[styles.invoiceDate, { color: palette.onSurfaceMuted, textAlign: "right" }]}>Unallocated {formatCurrency(payment.unallocated_amount)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

export function PosCustomerDetailsScreen({
  customer,
  onBack,
  onOpenInvoice,
  onOpenPaymentEntry,
  onReceivePayment,
  onStartSale,
}: PosCustomerDetailsScreenProps) {
  const { connectionStatus } = useNetworkStatus();
  const palette = useSellingPalette();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const [invoiceCount, setInvoiceCount] = useState(5);
  const [paymentCount, setPaymentCount] = useState(5);
  const [moreOpen, setMoreOpen] = useState(false);
  const isOffline = connectionStatus !== "online";
  const bootstrap = usePosBootstrap({
    manageFreshness: false,
  });
  const details = usePosCustomerDetails({
    customer,
    posProfile: bootstrap.data?.pos_profile.name,
  });
  const error = bootstrap.error ?? details.error;
  useEffect(() => {
    if (error) {
      toast.error(error, {
        title: "Could not load customer",
        dedupeKey: `customer-details-error:${customer}:${error}`,
      });
    }
  }, [customer, error, toast]);

  const hasUsableDetails = Boolean(
    bootstrap.data && !bootstrap.isScopeInvalidated && details.data &&
    (!details.error || details.isRecoverableError),
  );
  if ((bootstrap.isLoading || details.isLoading) && !hasUsableDetails) {
    return (
      <View style={[styles.state, { backgroundColor: palette.surface }]}>
        <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
          Loading customer details…
        </Text>
      </View>
    );
  }

  if (!details.data || !hasUsableDetails) {
    const message = error
      ? error
      : isOffline
        ? "Reconnect to the server to load this customer."
        : "Customer not found.";
    return (
      <View style={[styles.state, { backgroundColor: palette.surface }]}>
        <Text style={[styles.errorText, { color: palette.error }]}>{message}</Text>
        <Pressable
          accessibilityLabel="Retry customer details"
          accessibilityRole="button"
          onPress={() => {
            bootstrap.reload();
            details.reload();
          }}
          style={[
            styles.backButton,
            { borderColor: palette.border },
          ]}
        >
          <Text style={[styles.backButtonLabel, { color: palette.onSurface }]}>
            Retry
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Back to customers"
          accessibilityRole="button"
          onPress={onBack}
          style={[styles.backButton, { borderColor: palette.border }]}
        >
          <Text style={[styles.backButtonLabel, { color: palette.onSurface }]}>
            Back to customers
          </Text>
        </Pressable>
      </View>
    );
  }

  const { customer: profile } = details.data;
  const currency =
    profile.currency ?? bootstrap.data?.pos_profile.currency ?? "KES";
  const currencyPrecision = bootstrap.data?.pos_profile.currency_precision ?? 2;
  const phone =
    profile.mobile_no ||
    details.data.contact?.mobile_no ||
    details.data.contact?.phone;
  const email = profile.email_id || details.data.contact?.email_id;
  const address = formatAddress(details.data.address);
  const saleCustomer = {
    customer: profile.customer,
    customerName: profile.customer_name,
    isWalkin: profile.is_walkin,
    mobile: phone,
    taxId: profile.tax_id,
  };
  const canReceivePayment =
    Boolean(onReceivePayment) &&
    bootstrap.data?.pos_profile.allow_customer_payments !== false;

  return (
    <View style={[styles.screen, { backgroundColor: palette.surface }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
        <Pressable
          accessibilityLabel="Back to customers"
          accessibilityRole="button"
          onPress={onBack}
          style={[styles.backIconButton, { borderColor: palette.border }]}
        >
          <MaterialCommunityIcons
            color={palette.onSurface}
            name="arrow-left"
            size={22}
          />
        </Pressable>
        <View style={styles.heading}>
          <Text
                style={[styles.title, { color: palette.onSurface }]}
          >
            {profile.customer_name}
          </Text>
          <Text style={[styles.subtitle, { color: palette.onSurfaceMuted }]}>
            {profile.customer}
          </Text>
        </View>
        </View>

      <View style={[styles.summaryGrid, { backgroundColor: palette.surfaceContainer, borderRadius: radii.md, padding: spacing.md }]}>
        <SummaryValue
          label="Current balance"
          prominent
          value={typeof details.data.balance === "number" && Number.isFinite(details.data.balance) ? formatPosCurrency(details.data.balance, currency, currencyPrecision) : "Unavailable"}
        />
        <SummaryValue
          label="Loyalty points"
          sub={details.data.loyalty?.tier || details.data.loyalty?.program}
          value={
            details.data.loyalty
              ? details.data.loyalty.points.toLocaleString()
              : "Not enrolled"
          }
        />
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
      {onStartSale && <Pressable
        accessibilityLabel="Start new sale"
        onPress={() => onStartSale(saleCustomer)}
        style={[
          styles.startSaleButton,
          { backgroundColor: canReceivePayment && details.data.balance > 0 ? palette.surface : palette.primary, borderColor: palette.border, borderWidth: 1 },
        ]}
      >
        <MaterialCommunityIcons name="cart-outline" size={16} color={canReceivePayment && details.data.balance > 0 ? palette.onSurface : palette.onPrimary} />
        <Text style={[styles.startSaleButtonLabel, { color: canReceivePayment && details.data.balance > 0 ? palette.onSurface : palette.onPrimary }]}>
          New sale
        </Text>
      </Pressable>}
      {canReceivePayment ? (
        <Pressable
          accessibilityLabel="Receive payment"
          onPress={() => onReceivePayment?.(saleCustomer)}
          style={[
            styles.receivePaymentButton,
            { borderColor: palette.border, backgroundColor: details.data.balance > 0 ? palette.primary : palette.surface },
          ]}
        >
          <MaterialCommunityIcons name="credit-card-outline" size={16} color={details.data.balance > 0 ? palette.onPrimary : palette.onSurface} />
          <Text
            style={[styles.receivePaymentButtonLabel, { color: details.data.balance > 0 ? palette.onPrimary : palette.onSurface }]}
          >
            Receive payment
          </Text>
        </Pressable>
      ) : null}

</View>
      <View style={{ flexDirection: width >= 768 ? "row" : "column", gap: spacing.md }}>
      <View style={{ flex: 1 }}><DetailCard title="Contact information">
        <Text style={[styles.detailText, { color: palette.onSurfaceMuted }]}>
          {phone || "No phone number"}
        </Text>
        <Text style={[styles.detailText, { color: palette.onSurfaceMuted }]}>
          {email || "No email address"}
        </Text>
        {profile.tax_id ? (
          <Text style={[styles.detailText, { color: palette.onSurfaceMuted }]}>
            Tax ID: {profile.tax_id}
          </Text>
        ) : null}
      </DetailCard></View>

      <View style={{ flex: 1 }}>{details.data.addresses && bootstrap.data ? <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <CustomerAddressBook key={JSON.stringify([customer, bootstrap.data.pos_profile.name])} details={details.data}
          profile={bootstrap.data.pos_profile.name} online={!isOffline} refresh={details.reload} />
      </View> : <DetailCard title="Primary address">
        <Text style={[styles.detailText, { color: palette.onSurfaceMuted }]}>
          {address || "No permitted primary address available."}
        </Text>
      </DetailCard>}</View></View>

      <DetailCard title="Recent invoices">
        {width >= 768 && <RecordHead labels={["Invoice", "Date", "Grand total", "Outstanding", "Status"]} amounts={[2, 3]} />}
        {details.data.invoices?.length ? (
          <View style={styles.invoiceList}>
            {details.data.invoices.slice(0, invoiceCount).map((invoice) => (
              <CustomerInvoiceRow
                currency={currency}
                currencyPrecision={currencyPrecision}
                invoice={invoice}
                key={`${invoice.doctype || "Sales Invoice"}:${invoice.name}`}
                onPress={
                  onOpenInvoice ? () => onOpenInvoice(invoice) : undefined
                }
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.detailText, { color: palette.onSurfaceMuted }]}>
            No submitted invoices available.
          </Text>
        )}
      </DetailCard>

      {(details.data.invoices?.length ?? 0) > 5 && <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }} onPress={() => setInvoiceCount(invoiceCount >= details.data!.invoices!.length ? 5 : invoiceCount + 5)}><Text style={{ color: palette.primary }}>{invoiceCount >= details.data.invoices!.length ? "Show fewer invoices" : "Show more invoices"}</Text></Pressable>}
      <DetailCard title="Recent payments">
        {width >= 768 && <RecordHead labels={["Payment reference", "Date", "Mode", "Received", "Unallocated"]} amounts={[3, 4]} />}
        {details.data.payments?.length ? (
          <View style={styles.invoiceList}>
            {details.data.payments.slice(0, paymentCount).map((payment) => (
              <CustomerPaymentRow
                currency={currency}
                currencyPrecision={currencyPrecision}
                key={payment.name}
                onPress={
                  onOpenPaymentEntry
                    ? () => onOpenPaymentEntry(payment)
                    : undefined
                }
                payment={payment}
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.detailText, { color: palette.onSurfaceMuted }]}>
            No permitted Payment Entries available.
          </Text>
        )}
      </DetailCard>

      {(details.data.payments?.length ?? 0) > 5 && <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }} onPress={() => setPaymentCount(paymentCount >= details.data!.payments!.length ? 5 : paymentCount + 5)}><Text style={{ color: palette.primary }}>{paymentCount >= details.data.payments!.length ? "Show fewer payments" : "Show more payments"}</Text></Pressable>}
      <View style={[styles.card, { borderColor: palette.border }]}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen(!moreOpen)} style={{ minHeight: 44, justifyContent: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}><Text style={[styles.cardTitle, { color: palette.onSurface }]}>Additional customer information</Text><MaterialCommunityIcons name={moreOpen ? "chevron-up" : "chevron-down"} size={18} color={palette.onSurfaceMuted} /></View>
        </Pressable>
        {(moreOpen || width >= 768) && <>
          <Text style={{ color: palette.onSurface }}>Customer group: {profile.customer_group || "—"}</Text>
          <Text style={{ color: palette.onSurface }}>Customer type: {profile.customer_type || "—"}</Text>
          <Text style={{ color: palette.onSurface }}>Territory: {profile.territory || "—"}</Text>
          <Text style={{ color: palette.onSurface }}>Last updated: {formatDateTime(details.data.as_of)}</Text>
        </>}
      </View>
      {isOffline ? (
        <Text
          accessibilityRole="alert"
          style={[styles.offlineNotice, { color: palette.onSurfaceMuted }]}
        >
          Server confirmation is required before starting a sale or receiving payment.
        </Text>
      ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  actionDisabled: { opacity: 0.5 },
  backButton: {
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  backButtonLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  backIconButton: {
    alignItems: "center",
    borderRadius: radii.md,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  card: {
    borderTopWidth: 1,
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  content: { gap: 20, padding: spacing.md, paddingBottom: spacing.xxl },
  detailText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 14,
    lineHeight: typography.lineHeight.body,
  },
  errorText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    textAlign: "center",
  },
  receivePaymentButton: {
    flexDirection: "row", gap: 8,
    flexGrow: 1,
    flexBasis: 0,
    minHeight: 44,
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  receivePaymentButtonLabel: {
    flexShrink: 1, textAlign: "center",
    fontFamily: typography.fontFamily.semibold,
    fontSize: 14,
  },
  header: { alignItems: "flex-start", flexDirection: "row", gap: spacing.sm },
  heading: { flex: 1, gap: 4 },
  invoiceAmount: { flex: 1, gap: 2 },
  invoiceAmountLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.tiny,
  },
  invoiceAmountValue: {
    textAlign: "right",
    fontVariant: ["tabular-nums"],
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  invoiceAmounts: { flexDirection: "row", gap: spacing.sm },
  invoiceDate: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  invoiceIdentity: { flex: 1, gap: 2 },
  invoiceList: { gap: 0 },
  invoiceName: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  invoiceRow: {
    borderBottomWidth: 1,
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  invoiceRowHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing.sm,
  },
  invoiceStatus: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  paymentMode: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.tiny,
  },
  offlineNotice: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    textAlign: "center",
  },
  state: {
    alignItems: "center",
    flex: 1,
    gap: spacing.md,
    justifyContent: "center",
    padding: spacing.lg,
  },
  stateText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
  },
  startSaleButton: {
    flexDirection: "row", gap: 8,
    flexGrow: 1,
    flexBasis: 0,
    minHeight: 44,
    alignItems: "center",
    borderRadius: radii.md,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  startSaleButtonLabel: {
    flexShrink: 1, textAlign: "center",
    fontFamily: typography.fontFamily.semibold,
    fontSize: 14,
  },
  screen: { flex: 1 },
  subtitle: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
  },
  summaryGrid: { gap: 16 },
  summaryLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.tiny,
  },
  summarySubtext: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  summaryText: {
    fontVariant: ["tabular-nums"],
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  summaryValue: {
    borderRadius: radii.md,
    gap: 4,
  },
  title: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 20,
  },
});
