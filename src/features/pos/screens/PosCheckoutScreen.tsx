import { MobileField } from "@/components/forms/MobileField";
import { useValidationScroll } from "@/components/forms/useValidationScroll";
import { CheckoutPaymentControl } from "@/features/pos/components/CheckoutPaymentControl";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { Text } from "react-native-paper";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { getPendingCheckoutUploads, useCheckoutUploads } from "../checkoutUploads";

import { usePosBootstrap } from "@/features/pos/hooks/usePosBootstrap";
import {
  PosCheckoutFieldsCard,
  PosCheckoutFieldValues,
} from "@/features/pos/components/PosCheckoutFieldsCard";
import { PosFixedPageHeader } from "@/features/pos/components/PosFixedPageHeader";
import { CheckoutSection } from "@/features/pos/components/CheckoutSection";
import { GatewayDialogFrame } from "@/features/pos/components/GatewayDialogFrame";
import { ClearCartConfirmationDialog } from "@/features/pos/components/ClearCartConfirmationDialog";
import { ManagerPinApprovalDialog } from "@/features/pos/components/ManagerPinApprovalDialog";
import { usePosCustomerLoyalty } from "@/features/pos/hooks/usePosCustomerLoyalty";
import { useGatewayPayment } from "@/features/pos/hooks/useGatewayPayment";
import { useGatewayPaymentRealtime } from "@/features/pos/hooks/useGatewayPaymentRealtime";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useToast } from "@/components/feedback/ToastProvider";
import { useAppUpdateInstallSafety } from "@/features/appUpdates/AppUpdateProvider";
import {
  usePosCheckoutPreview,
  useSubmitPosCheckout,
} from "@/features/pos/hooks/usePosCheckout";
import {
  allocateAllToMode,
  allocatePaymentRemainderToNextMode,
  buildPaymentInputs,
  calculatePaymentAllocation,
  canCompletePaymentAllocation,
  createInitialPaymentAmounts,
  currencyScale,
  minorUnitsToInput,
  parsePaymentAmount,
  totalToMinorUnits,
} from "@/features/pos/paymentAllocation";
import {
  PosC2BGatewayPayment,
  PosBootstrapData,
  PosCartData,
  PosCartItem,
  PosCartSource,
  PosCheckoutResult,
  PosGatewayPaymentLink,
  PosOrderType,
  PosPaymentMode,
  PosSaleCustomer,
  PosSalespersonSession,
} from "@/features/pos/types";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";

type PosCheckoutScreenProps = {
  confirmedPreview?: import("../cartPreview").ConfirmedCartPreview | null;
  receiptTaxId?: string;
  currency: string;
  items: PosCartItem[];
  onApplyDeliveryCharge?: (
    itemCode: string,
    amount?: number,
  ) => Promise<PosCartData | null>;
  onBack: () => void;
  onClear?: (managerPinToken?: string) => Promise<void>;
  onComplete: (result: PosCheckoutResult) => void;
  onHold?: () => Promise<{ name: string } | null>;
  onMaterializeGatewayDraft?: () => Promise<PosCartSource | null>;
  onSalespersonTokenExpired?: () => void;
  shippingAddressName?: string;
  initialCheckoutFieldValues?: PosCheckoutFieldValues;
  orderType: PosOrderType;
  priceList?: string;
  saleCustomer: PosSaleCustomer | null;
  salesperson?: PosSalespersonSession | null;
  sourceInvoice?: PosCartSource | null;
  subtotal: number;
  /** Workspace/session authority; cached preview data cannot override this gate. */
  transactionReady: boolean;
  sessionVerificationKey?: string;
  /** Workspace-owned configuration; prevents checkout from creating another bootstrap owner. */
  bootstrapData?: PosBootstrapData | null;
};

function formatCurrency(amount: number, currency: string, precision = 2) {
  return new Intl.NumberFormat(undefined, {
    currency,
    currencyDisplay: "code",
    maximumFractionDigits: precision,
    minimumFractionDigits: precision,
    style: "currency",
  }).format(amount);
}

function today() {
  // Delivery and due dates are calendar dates in the cashier's local
  // timezone. Formatting through ISO first converts midnight to UTC, which
  // makes East-African users see yesterday during the first few hours of the
  // day.
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(dateFromInput(value));
}

function taxLabel(
  description?: string,
  accountHead?: string,
  rate?: number,
) {
  const name = description || accountHead || "Tax";
  const rateLabel = rate ? ` · ${rate}%` : "";
  return `${name}${rateLabel}`;
}

function isSuccessfulGatewayPayment(link?: PosGatewayPaymentLink) {
  return link?.status === "Authorized" || link?.status === "Paid";
}

function isPendingGatewayPayment(link?: PosGatewayPaymentLink) {
  return link?.status === "Draft" || link?.status === "Pending";
}

function createGatewayIdempotencyKey(modeOfPayment: string) {
  return `mobile-gateway-${modeOfPayment}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function isCheckoutFieldValuePresent(
  fieldtype: string,
  value: string | undefined,
) {
  if (fieldtype === "Check") return value === "1" || value === "true";
  return Boolean(value?.trim());
}

/**
 * Final online-only checkout. Invoice totals are previewed by Frappe before
 * payment is entered; the submit endpoint repeats all stock and pricing checks.
 */
export function PosCheckoutScreen({
  confirmedPreview,
  receiptTaxId,
  currency,
  items,
  onApplyDeliveryCharge,
  onBack,
  onClear,
  onComplete,
  onHold,
  onMaterializeGatewayDraft,
  initialCheckoutFieldValues,
  onSalespersonTokenExpired,
  shippingAddressName,
  orderType,
  priceList,
  saleCustomer,
  salesperson,
  sourceInvoice,
  subtotal,
  bootstrapData,
  transactionReady,
  sessionVerificationKey,
}: PosCheckoutScreenProps) {
  // A verified APK can wait; never offer or launch installation while the
  // cashier is reviewing or submitting a checkout.
  useAppUpdateInstallSafety(true);
  const palette = useSellingPalette();
  const toast = useToast();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [footerHeight, setFooterHeight] = useState(0);
  const wide = width >= 1024 && fontScale < 1.5;
  const stackedPayments = width / fontScale < 280;
  const styles = createStyles(palette, wide, stackedPayments);
  const [clearConfirmation, setClearConfirmation] = useState(false);
  const [clearApproval, setClearApproval] = useState(false);
  const [clearing, setClearing] = useState(false);
  const clearingRef = useRef(false);
  const bootstrapResource = usePosBootstrap({
    enabled: !bootstrapData,
    manageFreshness: false,
  });
  const bootstrap = bootstrapData
    ? {
        ...bootstrapResource,
        data: bootstrapData,
        error: null,
        isLoading: false,
      }
    : bootstrapResource;
  const profile = bootstrap.data?.pos_profile;
  const transactionAvailable = transactionReady;
  const isInvoice = orderType === "Invoice";
  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [loyaltyInput, setLoyaltyInput] = useState("");
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const [isApplyingLoyalty, setIsApplyingLoyalty] = useState(false);
  const [checkoutTaxId, setCheckoutTaxId] = useState("");
  const [checkoutFieldValues, setCheckoutFieldValues] =
    useState<PosCheckoutFieldValues>(initialCheckoutFieldValues ?? {});
  const pendingAttachmentUploads = useCheckoutUploads();
  const [deliveryChargeAmount, setDeliveryChargeAmount] = useState<
    string | null
  >(null);
  const [appliedDeliveryChargeAmount, setAppliedDeliveryChargeAmount] =
    useState<string | null>(null);
  const [deliveryChargeError, setDeliveryChargeError] = useState<string | null>(
    null,
  );
  const [isApplyingDeliveryCharge, setIsApplyingDeliveryCharge] =
    useState(false);
  const preview = usePosCheckoutPreview(
    isInvoice && bootstrap.data && transactionAvailable
      ? {
          customer: saleCustomer?.customer,
          items,
          loyaltyPoints,
          posProfile: bootstrap.data.pos_profile.name,
          priceList,
          verificationKey: sessionVerificationKey,
        }
      : null,
    confirmedPreview,
  );
  const checkout = useSubmitPosCheckout();
  const validationPending = !transactionAvailable || (isInvoice && (preview.isLoading || !preview.data || Boolean(preview.error)));
  useEffect(() => {
    if (checkout.salespersonTokenExpired) onSalespersonTokenExpired?.();
  }, [checkout.salespersonTokenExpired, onSalespersonTokenExpired]);
  const gatewayPayment = useGatewayPayment();
  const [paymentAmounts, setPaymentAmounts] = useState<Record<string, string>>(
    {},
  );
  const [paymentReferences, setPaymentReferences] = useState<
    Record<string, { referenceDate: string; referenceNo: string }>
  >({});
  const [gatewayLinks, setGatewayLinks] = useState<
    Record<string, PosGatewayPaymentLink | undefined>
  >({});
  const [activeGatewayMode, setActiveGatewayMode] =
    useState<PosPaymentMode | null>(null);
  const [gatewayPhone, setGatewayPhone] = useState("");
  const [gatewayPhoneError, setGatewayPhoneError] = useState<string | null>(
    null,
  );
  const [gatewayValidationAttempted, setGatewayValidationAttempted] = useState(false);
  const gatewayPhoneInput = useRef<TextInput>(null);
  const resolveCustomerPhoneRef = useRef(gatewayPayment.resolveCustomerPhone);
  resolveCustomerPhoneRef.current = gatewayPayment.resolveCustomerPhone;
  const [gatewayMethod, setGatewayMethod] = useState<"STK" | "C2B">("STK");
  const [c2bQuery, setC2bQuery] = useState("");
  const [c2bResults, setC2bResults] = useState<PosC2BGatewayPayment[]>([]);
  const [isC2bSearching, setIsC2bSearching] = useState(false);
  const [hasC2bSearched, setHasC2bSearched] = useState(false);
  const [isCreditSale, setIsCreditSale] = useState(false);
  const appliedSaleTypeDefault = useRef(false);
  const initializedPaymentKey = useRef<string | null>(null);
  const previousPaymentTotalMinor = useRef<number | null>(null);
  const gatewayAttempts = useRef<Record<string, { key: string; previousTerminal?: string }>>({});
  const gatewayInFlight = useRef(false);
  const [startingGateway, setStartingGateway] = useState(false);
  const autoCheckoutLink = useRef<string | null>(null);
  const [dueDate, setDueDate] = useState(today());
  const [deliveryDate, setDeliveryDate] = useState(today());
  const [isDueDatePickerVisible, setIsDueDatePickerVisible] = useState(false);
  const [isDeliveryDatePickerVisible, setIsDeliveryDatePickerVisible] =
    useState(false);
  const [referenceDateMode, setReferenceDateMode] = useState<string | null>(
    null,
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [invalidCheckoutField, setInvalidCheckoutField] = useState<string>();
  const [validationAttempted, setValidationAttempted] = useState(false);
  const { scrollRef, targetRef, reveal } = useValidationScroll();
  const referenceInputs = useRef<Record<string, TextInput | null>>({});
  const submissionInProgressRef = useRef(false);
  const [isHolding, setIsHolding] = useState(false);
  const [holdError, setHoldError] = useState<string | null>(null);
  const resolvedPhoneCustomerRef = useRef<string | null>(null);
  useEffect(() => {
    const message = validationError || checkout.error;
    if (message) {
      toast.error(message, {
        dedupeKey: `checkout-error:${message}`,
        title: "Checkout needs attention",
      });
    }
  }, [checkout.error, toast, validationError]);
  useEffect(() => {
    if (!preview.error || !preview.data) return;
    toast.error(preview.error, {
      title: "Could not refresh prices",
      dedupeKey: `checkout-preview-error:${preview.error}`,
    });
  }, [preview.data, preview.error, toast]);
  useEffect(() => {
    if (holdError) toast.error(holdError, { title: "Could not hold sale" });
  }, [holdError, toast]);

  useEffect(() => {
    const message = deliveryChargeError || loyaltyError;
    if (message) {
      toast.error(message, {
        title: "Checkout needs attention",
        dedupeKey: `checkout-field-error:${message}`,
      });
    }
  }, [deliveryChargeError, loyaltyError, toast]);

  // Customer phone resolution runs quietly while checkout opens so a cashier
  // can still choose cash, cheque, or another non-gateway payment. Surface a
  // missing number only after an STK gateway is actually opened; the same
  // message remains beside the phone field for contextual guidance.
  useEffect(() => {
    if (!activeGatewayMode || gatewayMethod !== "STK" || !gatewayPhoneError)
      return;
    toast.error(gatewayPhoneError, {
      title: "Gateway payment needs attention",
      dedupeKey: `gateway-phone-error:${activeGatewayMode.mode_of_payment}:${gatewayPhoneError}`,
    });
  }, [activeGatewayMode, gatewayMethod, gatewayPhoneError, toast]);

  useEffect(() => {
    const customerName = saleCustomer?.customer;
    const localPhone = saleCustomer?.mobile?.trim();

    if (!customerName) {
      resolvedPhoneCustomerRef.current = null;
      const resetTimer = setTimeout(() => setGatewayPhone(""), 0);
      return () => clearTimeout(resetTimer);
    }

    if (localPhone) {
      resolvedPhoneCustomerRef.current = customerName;
      const phoneTimer = setTimeout(
        () => {
          setGatewayPhone((current) =>
            current === localPhone ? current : localPhone,
          );
          setGatewayPhoneError(null);
        },
        0,
      );
      return () => clearTimeout(phoneTimer);
    }

    if (
      resolvedPhoneCustomerRef.current === customerName ||
      !profile?.name
    ) {
      return;
    }

    resolvedPhoneCustomerRef.current = customerName;
    let cancelled = false;
    if (!resolveCustomerPhoneRef.current) return;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        setGatewayPhone("");
        setGatewayPhoneError(null);
      }
    });
    void Promise.resolve(
      resolveCustomerPhoneRef.current({
        customer: customerName,
        posProfile: profile.name,
      }),
    )
      .then((resolved) => {
        const phone = resolved?.mobile_no?.trim();
        if (cancelled) return;
        if (phone) {
          setGatewayPhone(phone);
          setGatewayPhoneError(null);
        } else {
          setGatewayPhoneError(
            "No phone number was found for this customer. Enter one manually.",
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGatewayPhoneError(
            "Could not find the customer phone. Enter one manually.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    profile?.name,
    saleCustomer?.customer,
    saleCustomer?.mobile,
  ]);

  const updateGatewayPaymentFromRealtime = useCallback(
    (payment: PosGatewayPaymentLink) => {
      setGatewayLinks((current) => {
        const currentLink = current[payment.mode_of_payment];
        if (!currentLink || currentLink.name !== payment.name) return current;
        return {
          ...current,
          [payment.mode_of_payment]: { ...currentLink, ...payment },
        };
      });
    },
    [],
  );
  useGatewayPaymentRealtime(updateGatewayPaymentFromRealtime);

  const transactionDoctype = isInvoice
    ? profile?.invoice_mode || "Sales Invoice"
    : "Sales Order";
  const activeWorkflow = profile?.workflow?.enabled
    ? profile.workflow.workflows[transactionDoctype]
    : undefined;
  const initialWorkflowAction = activeWorkflow?.transitions?.[0]?.action;
  const isEditingWorkflowDraft = Boolean(sourceInvoice && activeWorkflow);
  const requiredCheckoutField = profile?.checkout_fields
    ?.filter((field) => field.doctype === transactionDoctype && !["shipping_address_name", "shipping_address"].includes(field.fieldname))
    .find(
      (field) =>
        field.required &&
        !isCheckoutFieldValuePresent(
          field.fieldtype,
          checkoutFieldValues[field.fieldname],
        ),
    );
  const customerLoyalty = usePosCustomerLoyalty(
    isInvoice ? saleCustomer?.customer : undefined,
    profile?.name,
  );
  const profilePaymentModes = profile?.modes_of_payment ?? [];
  const manualModes = (bootstrap.data?.payment_modes ?? [])
    .filter((mode) => !mode.payment_gateway)
    .map((mode) => ({
      ...mode,
      requires_reference:
        mode.requires_reference ??
        profilePaymentModes.find(
          (profileMode) => profileMode.mode_of_payment === mode.mode_of_payment,
        )?.requires_reference,
    }));
  const gatewayModes = (bootstrap.data?.payment_modes ?? []).filter((mode) =>
    Boolean(mode.payment_gateway),
  );
  const paymentModes = [...manualModes, ...gatewayModes];
  const invoiceTotal = isInvoice
    ? (preview.data?.totals.rounded_total ??
      preview.data?.totals.grand_total ??
      subtotal)
    : subtotal;
  const loyaltyAmount = isInvoice ? (preview.data?.loyalty_amount ?? 0) : 0;
  const total = Math.max(invoiceTotal - loyaltyAmount, 0);
  const netTotal = preview.data?.totals.net_total ?? invoiceTotal;
  const grandTotal = preview.data?.totals.grand_total ?? invoiceTotal;
  const roundedTotal = preview.data?.totals.rounded_total;
  const postingDate = preview.data?.posting_date ?? today();
  const precision = profile?.currency_precision ?? 2;
  const totalMinor = totalToMinorUnits(total, precision);
  const availableLoyaltyPoints = Math.max(
    Math.floor(customerLoyalty.data?.points ?? 0),
    0,
  );
  const loyaltyConversionFactor = Math.max(
    customerLoyalty.data?.conversion_factor ?? 0,
    0,
  );
  const maximumLoyaltyPoints =
    loyaltyConversionFactor > 0
      ? Math.min(
          availableLoyaltyPoints,
          Math.floor(invoiceTotal / loyaltyConversionFactor),
        )
      : 0;
  const loyaltyInputPoints = /^\d+$/.test(loyaltyInput)
    ? Number(loyaltyInput)
    : null;
  const loyaltyInputError = Boolean(
    loyaltyInput &&
    (!loyaltyInputPoints || loyaltyInputPoints > maximumLoyaltyPoints),
  );
  const appliedLoyaltyPoints = Math.floor(preview.data?.loyalty_points ?? 0);
  const isLoyaltySelectionValid = appliedLoyaltyPoints <= maximumLoyaltyPoints;
  const isWalkinCustomer = Boolean(saleCustomer?.isWalkin);
  const deliveryChargeItem = profile?.delivery_charge_item;
  const deliveryChargeEnabled = Boolean(
    profile?.allow_delivery_charges && deliveryChargeItem,
  );
  const deliveryChargeCanChange =
    profile?.allow_delivery_charge_change !== false;
  const deliveryChargeCartItem = items.find(
    (item) => item.item_code === deliveryChargeItem,
  );
  const displayedDeliveryChargeAmount =
    deliveryChargeAmount ??
    (deliveryChargeCartItem
      ? minorUnitsToInput(
          totalToMinorUnits(deliveryChargeCartItem.rate, precision),
          precision,
        )
      : "");
  const typedDeliveryChargeMinor = parsePaymentAmount(
    displayedDeliveryChargeAmount,
    precision,
  );
  const appliedDeliveryChargeMinor =
    appliedDeliveryChargeAmount !== null
      ? parsePaymentAmount(appliedDeliveryChargeAmount, precision)
      : deliveryChargeCartItem
        ? totalToMinorUnits(deliveryChargeCartItem.rate, precision)
        : 0;
  const deliveryChargeDirty =
    deliveryChargeAmount !== null &&
    (typedDeliveryChargeMinor === null ||
      typedDeliveryChargeMinor !== appliedDeliveryChargeMinor);
  const allocation = calculatePaymentAllocation(
    paymentModes,
    paymentAmounts,
    totalMinor,
    precision,
  );
  const allocationInputs = buildPaymentInputs(
    paymentModes,
    paymentAmounts,
    precision,
    paymentReferences,
  );
  const paymentInputs = allocationInputs.map((payment) => {
    const gatewayLink = gatewayLinks[payment.mode_of_payment];
    return gatewayLink && isSuccessfulGatewayPayment(gatewayLink)
      ? { ...payment, gateway_payment_link: gatewayLink.name }
      : payment;
  });
  const paymentModeKey = paymentModes
    .map((mode) => mode.mode_of_payment)
    .join("|");
  const hasNonCashOverpayment = allocation.nonCashMinor > totalMinor;
  const missingReferenceMode = paymentInputs.find(
    (payment) =>
      manualModes.find(
        (mode) => mode.mode_of_payment === payment.mode_of_payment,
      )?.requires_reference && !payment.reference_no,
  )?.mode_of_payment;
  const hasMissingPaymentReference = Boolean(missingReferenceMode);
  const hasUnverifiedGatewayPayment = allocationInputs.some(
    (payment) =>
      gatewayModes.some(
        (mode) => mode.mode_of_payment === payment.mode_of_payment,
      ) && (!isSuccessfulGatewayPayment(gatewayLinks[payment.mode_of_payment]) ||
        totalToMinorUnits(gatewayLinks[payment.mode_of_payment]!.amount, precision) !==
          totalToMinorUnits(payment.amount, precision)),
  );
  const allowsSalesOrderAdvancePayments = Boolean(
    !isInvoice && profile?.allow_sales_order_payments,
  );
  const hasSalesOrderAdvanceOverpayment =
    allowsSalesOrderAdvancePayments && allocation.allocatedMinor > totalMinor;
  const canUseCredit = Boolean(isInvoice && profile?.allow_credit_sales);
  const hasProtectedGatewayPayment = Object.values(gatewayLinks).some(link =>
    isPendingGatewayPayment(link) || (isSuccessfulGatewayPayment(link) && !link?.consumed));
  const canSubmitPayment = Boolean(
    isInvoice
      ? (totalMinor === 0 || paymentModes.length) &&
          (isCreditSale
            ? !allocation.hasInvalidAmount && allocation.allocatedMinor === 0 && !hasProtectedGatewayPayment
            : canCompletePaymentAllocation(
                allocation,
                totalMinor,
                Boolean(profile?.allow_partial_payment),
              )) &&
          !hasMissingPaymentReference &&
          !hasUnverifiedGatewayPayment
      : !allowsSalesOrderAdvancePayments ||
          (!allocation.hasInvalidAmount &&
            !hasSalesOrderAdvanceOverpayment &&
            !hasMissingPaymentReference &&
            !hasUnverifiedGatewayPayment),
  );
  const isPaymentOverpaid = allocation.remainingMinor < 0;
  const paymentBalanceLabel = isPaymentOverpaid
    ? "Change"
    : isCreditSale ||
        (allocation.remainingMinor > 0 && profile?.allow_partial_payment)
      ? "Outstanding"
      : "Remaining";
  const paymentStatus = allocation.hasInvalidAmount
    ? "Invalid allocation"
    : hasUnverifiedGatewayPayment
      ? "Gateway verification required"
      : hasMissingPaymentReference
        ? "Reference required"
        : hasSalesOrderAdvanceOverpayment
          ? "Advance exceeds order total"
          : hasNonCashOverpayment
            ? "Overpayment not allowed"
            : isPaymentOverpaid
              ? "Change due"
              : !isInvoice
                ? allocation.allocatedMinor > 0
                  ? "Advance payment"
                  : "No advance"
                : allocation.remainingMinor === 0
                  ? "Fully allocated"
                  : isCreditSale && allocation.allocatedMinor > 0
                    ? "Deposit + credit"
                    : isCreditSale
                      ? "Credit sale"
                      : profile?.allow_partial_payment
                        ? "Partial payment"
                        : "Payment incomplete";
  const isReadyToSubmit = Boolean(
    items.length &&
    transactionAvailable &&
    !pendingAttachmentUploads &&
    !requiredCheckoutField &&
    (!isInvoice || (!preview.isLoading && !preview.error && Boolean(preview.data))) &&
    !checkout.isSubmitting &&
    !isApplyingDeliveryCharge &&
    !deliveryChargeDirty &&
    !isApplyingLoyalty &&
    isLoyaltySelectionValid &&
    (isInvoice
      ? isCreditSale
        ? dueDate >= postingDate && canSubmitPayment
        : canSubmitPayment
      : deliveryDate >= today() && canSubmitPayment),
  );
  const paidAmount = allocation.allocatedMinor / currencyScale(precision);
  const invalidDueDate = isCreditSale && (!dueDate || dueDate < postingDate);
  const invalidDeliveryDate = !isInvoice && (!deliveryDate || deliveryDate < today());
  // Permit field validation, never an unchecked submission.
  const canRevealMissingField = Boolean(requiredCheckoutField || hasMissingPaymentReference || invalidDueDate || invalidDeliveryDate);
  const submitDisabled = validationPending || checkout.isSubmitting || clearing || isHolding ||
    isApplyingDeliveryCharge || isApplyingLoyalty || !items.length ||
    pendingAttachmentUploads > 0 || (!isReadyToSubmit && !canRevealMissingField);
  const checkoutBalanceAmount = Math.abs(
    allocation.remainingMinor / currencyScale(precision),
  );
  const checkoutBalanceLabel = isPaymentOverpaid
    ? "Cash change"
    : isCreditSale || allocation.remainingMinor > 0
      ? "Outstanding"
      : "Balance";

  useEffect(() => {
    if (appliedSaleTypeDefault.current || !profile) return;
    setIsCreditSale(
      Boolean(
        isInvoice &&
        profile.allow_credit_sales &&
        profile.default_sale_type === "Credit Sale",
      ),
    );
    appliedSaleTypeDefault.current = true;
  }, [isInvoice, profile]);

  useEffect(() => {
    if (!isInvoice || isCreditSale || !manualModes.length || totalMinor <= 0)
      return;
    const nextKey = `${paymentModeKey}:${totalMinor}`;
    if (initializedPaymentKey.current === nextKey) return;
    initializedPaymentKey.current = nextKey;
    const previousTotalMinor = previousPaymentTotalMinor.current;
    previousPaymentTotalMinor.current = totalMinor;
    if (previousTotalMinor === null || previousTotalMinor === totalMinor) {
      setPaymentAmounts(
        createInitialPaymentAmounts(manualModes, totalMinor, precision),
      );
      return;
    }

    // A server-applied delivery charge changes the amount due after payment has
    // been allocated. Keep a settled allocation settled by adding only the
    // delta to the profile's default mode; keep incomplete allocations intact.
    setPaymentAmounts((current) => {
      const previousAllocation = calculatePaymentAllocation(
        manualModes,
        current,
        previousTotalMinor,
        precision,
      );
      if (previousAllocation.remainingMinor !== 0) return current;
      const defaultMode =
        manualModes.find((mode) => mode.default) || manualModes[0];
      const currentMinor =
        parsePaymentAmount(
          current[defaultMode.mode_of_payment] || "",
          precision,
        ) || 0;
      return {
        ...current,
        [defaultMode.mode_of_payment]: minorUnitsToInput(
          Math.max(currentMinor + totalMinor - previousTotalMinor, 0),
          precision,
        ),
      };
    });
  }, [
    isCreditSale,
    isInvoice,
    manualModes,
    paymentModeKey,
    precision,
    totalMinor,
  ]);

  useEffect(() => {
    const link = activeGatewayMode
      ? gatewayLinks[activeGatewayMode.mode_of_payment]
      : undefined;
    if (!link || !isPendingGatewayPayment(link)) return;
    const timeout = setTimeout(() => void refreshGatewayPayment(), 3000);
    return () => clearTimeout(timeout);
    // The poll must restart only when its server link changes, not while a request updates local UI state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGatewayMode, gatewayLinks]);

  const activeGatewayLink = activeGatewayMode
    ? gatewayLinks[activeGatewayMode.mode_of_payment]
    : undefined;
  const isActiveGatewayPending = isPendingGatewayPayment(activeGatewayLink);
  const isActiveGatewayVerified = isSuccessfulGatewayPayment(activeGatewayLink);
  function gatewayLimit(name: string) {
    return Math.max(0, totalMinor - paymentModes.reduce((sum, mode) =>
      sum + (mode.mode_of_payment === name ? 0 :
        (parsePaymentAmount(paymentAmounts[mode.mode_of_payment] || "", precision) ?? totalMinor)), 0));
  }
  const gatewayMinor = activeGatewayMode
    ? parsePaymentAmount(paymentAmounts[activeGatewayMode.mode_of_payment] || "", precision) : null;
  const gatewayMaximum = activeGatewayMode ? gatewayLimit(activeGatewayMode.mode_of_payment) : 0;
  const validGatewayAmount = gatewayMinor !== null && gatewayMinor > 0 && gatewayMinor <= gatewayMaximum;
  const gatewayLocked = startingGateway || gatewayPayment.isWorking || isActiveGatewayPending || isActiveGatewayVerified;

  // Only a payment explicitly started here may finish this invoice. Consume the
  // intent even if blocked: filling a missing checkout field later must not post it.
  useEffect(() => {
    if (!autoCheckoutLink.current) return;
    const link = Object.values(gatewayLinks).find(l => l?.name === autoCheckoutLink.current);
    if (!link || isPendingGatewayPayment(link)) return;
    autoCheckoutLink.current = null;
    if (link.status === "Paid" && !link.consumed && !link.handover_required &&
      (!link.currency || link.currency === currency) && isInvoice && !activeWorkflow && !isCreditSale &&
      isReadyToSubmit && totalMinor > 0 && allocation.remainingMinor === 0 &&
      totalToMinorUnits(link.amount, precision) === totalMinor &&
      paymentInputs.some(p => p.gateway_payment_link === link.name)) requestSubmit();
  });

  useEffect(() => {
    if (!activeGatewayLink || !isActiveGatewayVerified) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setActiveGatewayMode(null);
    });
    return () => {
      cancelled = true;
    };
  }, [activeGatewayLink, isActiveGatewayVerified]);

  function selectPaymentMode(mode: string) {
    if (validationPending) return;
    if (isCreditSale) return;
    setPaymentAmounts(
      allocateAllToMode(paymentModes, mode, totalMinor, precision),
    );
    setActiveGatewayMode(null);
  }

  function setPaymentAmount(mode: string, amount: string) {
    if (validationPending || isCreditSale) return;
    setPaymentAmounts((current) => {
      const next = { ...current, [mode]: amount };
      return profile?.auto_allocate_payment_balance
        ? allocatePaymentRemainderToNextMode(
            manualModes,
            next,
            mode,
            totalMinor,
            precision,
          )
        : next;
    });
  }

  function openGatewayPayment(mode: PosPaymentMode) {
    if (validationPending) return;
    if (profile?.shipping_address_required?.[transactionDoctype] && !shippingAddressName) {
      setValidationError("This customer needs an address before you can continue. Add a primary address to the customer, or ask your manager to add one.");
      return;
    }
    if (isCreditSale) return;
    gatewayPayment.clearError();
    const name = mode.mode_of_payment;
    const existing = gatewayLinks[name];
    const initial = createInitialPaymentAmounts(manualModes, totalMinor, precision);
    if (existing && (isPendingGatewayPayment(existing) || isSuccessfulGatewayPayment(existing))) {
      setPaymentAmounts({...paymentAmounts,[name]:minorUnitsToInput(totalToMinorUnits(existing.amount,precision),precision)});
    } else if (!paymentAmounts[name]) {
      const untouched = paymentModes.every(m => (paymentAmounts[m.mode_of_payment] || "") === (initial[m.mode_of_payment] || ""));
      setPaymentAmounts(untouched ? allocateAllToMode(paymentModes,name,totalMinor,precision) :
        {...paymentAmounts,[name]:minorUnitsToInput(gatewayLimit(name),precision)});
    }
    setGatewayPhone((current) => saleCustomer?.mobile?.trim() || current);
    setGatewayMethod("STK");
    setC2bQuery("");
    setC2bResults([]);
    setHasC2bSearched(false);
    setActiveGatewayMode(mode);
    setGatewayValidationAttempted(false);
  }

  function clearGatewayPayment(modeOfPayment: string) {
    setGatewayLinks((current) => ({ ...current, [modeOfPayment]: undefined }));
    setPaymentAmounts(current => ({...current, [modeOfPayment]: ""}));
    setActiveGatewayMode(null);
  }

  function gatewayKey(mode: string) {
    const link = gatewayLinks[mode];
    const previousTerminal = link && ["Failed","Cancelled","Expired"].includes(link.status) ? link.name : undefined;
    const attempt = gatewayAttempts.current[mode];
    if (attempt && attempt.previousTerminal === previousTerminal) return attempt.key;
    const key = createGatewayIdempotencyKey(mode);
    gatewayAttempts.current[mode] = {key,previousTerminal};
    return key;
  }

  async function startGateway(action: () => Promise<void>) {
    if (validationPending) return;
    if (gatewayInFlight.current || gatewayLocked) return;
    gatewayInFlight.current = true;
    setStartingGateway(true);
    try { await action(); }
    catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not confirm payment. Please retry.");
    }
    finally { gatewayInFlight.current = false; setStartingGateway(false); }
  }

  async function confirmGatewayTotal() {
    if (!isInvoice) return;
    const refreshed = await preview.revalidate();
    const refreshedTotal = refreshed.totals.rounded_total ?? refreshed.totals.grand_total;
    if (refreshedTotal === undefined || !Number.isFinite(refreshedTotal)) {
      throw new Error("Could not confirm the payment total. Please retry.");
    }
    const payable = Math.max(
      refreshedTotal - (refreshed.loyalty_amount ?? 0), 0,
    );
    if (totalToMinorUnits(payable, precision) !== totalMinor) {
      throw new Error("The total has changed. Review the updated amount before requesting payment.");
    }
  }

  async function initiateGatewayPayment() {
    if (!activeGatewayMode || !profile) return;
    const amountMinor =
      parsePaymentAmount(
        paymentAmounts[activeGatewayMode.mode_of_payment] || "",
        precision,
      ) || 0;
    if (!validGatewayAmount || gatewayLocked) return;
    setGatewayValidationAttempted(true);
    if (!gatewayPhone.trim()) { gatewayPhoneInput.current?.focus(); return; }
    await confirmGatewayTotal();
    const modeOfPayment = activeGatewayMode.mode_of_payment;
    const idempotencyKey = gatewayKey(modeOfPayment);
    // Gateway providers need a stable transaction reference. A brand-new
    // local cart has no document name yet, so materialize the same draft the
    // SPA uses before opening the gateway payment. Existing drafts continue
    // using their original document name.
    const gatewaySource = sourceInvoice ||
      (onMaterializeGatewayDraft ? await onMaterializeGatewayDraft() : null);
    if (onMaterializeGatewayDraft && !gatewaySource) return;
    const link = await gatewayPayment.initiate({
      amount: amountMinor / currencyScale(precision),
      accountReference: gatewaySource?.name,
      currency,
      customer: saleCustomer?.customer,
      idempotencyKey,
      modeOfPayment,
      phoneNumber: gatewayPhone.trim(),
      posProfile: profile.name,
    });
    if (link) {
      autoCheckoutLink.current = amountMinor === totalMinor ? link.name : null;
      setGatewayLinks((current) => ({ ...current, [modeOfPayment]: link }));
    }
  }

  async function refreshGatewayPayment() {
    if (!activeGatewayMode) return;
    const modeOfPayment = activeGatewayMode.mode_of_payment;
    const link = gatewayLinks[modeOfPayment];
    if (!link) return;
    const nextLink = await gatewayPayment.getStatus(link.name);
    if (nextLink)
      setGatewayLinks((current) => ({ ...current, [modeOfPayment]: nextLink }));
  }

  async function cancelGatewayPayment() {
    if (!activeGatewayMode) return;
    const link = gatewayLinks[activeGatewayMode.mode_of_payment];
    if (link) {
      const cancelled = await gatewayPayment.cancel(link.name);
      if (!cancelled || cancelled.status !== "Cancelled") return;
    }
    delete gatewayAttempts.current[activeGatewayMode.mode_of_payment];
    autoCheckoutLink.current = null;
    clearGatewayPayment(activeGatewayMode.mode_of_payment);
  }

  async function searchC2BGatewayPayments() {
    if (!activeGatewayMode || !profile || c2bQuery.trim().length < 3) return;
    setIsC2bSearching(true);
    setHasC2bSearched(true);
    const payments = await gatewayPayment.searchC2B({
      currency,
      customer: saleCustomer?.customer,
      modeOfPayment: activeGatewayMode.mode_of_payment,
      posProfile: profile.name,
      query: c2bQuery.trim(),
    });
    setC2bResults(payments || []);
    setIsC2bSearching(false);
  }

  async function attachC2BGatewayPayment(payment: PosC2BGatewayPayment) {
    if (!activeGatewayMode || !profile) return;
    const modeOfPayment = activeGatewayMode.mode_of_payment;
    const amountMinor =
      parsePaymentAmount(paymentAmounts[modeOfPayment] || "", precision) || 0;
    if (
      !validGatewayAmount || gatewayLocked ||
      totalToMinorUnits(payment.amount, precision) !== amountMinor
    )
      return;
    await confirmGatewayTotal();
    const idempotencyKey = gatewayKey(modeOfPayment);
    const link = await gatewayPayment.attachC2B({
      amount: amountMinor / currencyScale(precision),
      currency,
      customer: saleCustomer?.customer,
      idempotencyKey,
      modeOfPayment,
      posProfile: profile.name,
      transactionReference: payment.transaction_id,
    });
    if (link) {
      autoCheckoutLink.current = amountMinor === totalMinor ? link.name : null;
      setGatewayLinks((current) => ({ ...current, [modeOfPayment]: link }));
      setActiveGatewayMode(null);
    }
  }

  function setPaymentReferenceNo(mode: string, referenceNo: string) {
    setValidationError(null);
    setPaymentReferences((current) => ({
      ...current,
      [mode]: {
        referenceDate: current[mode]?.referenceDate || today(),
        referenceNo,
      },
    }));
  }

  function setPaymentReferenceDate(mode: string, referenceDate: string) {
    setPaymentReferences((current) => ({
      ...current,
      [mode]: { referenceDate, referenceNo: current[mode]?.referenceNo || "" },
    }));
  }

  function setSaleType(nextCreditSale: boolean) {
    if (profile?.lock_sale_type || checkout.isSubmitting || isHolding || clearing || startingGateway || gatewayPayment.isWorking ||
        (nextCreditSale && hasProtectedGatewayPayment)) return;
    setIsCreditSale(nextCreditSale);
    setPaymentAmounts(
      nextCreditSale
        ? Object.fromEntries(
            paymentModes.map((mode) => [mode.mode_of_payment, ""]),
          )
        : createInitialPaymentAmounts(manualModes, totalMinor, precision),
    );
    setGatewayLinks({});
    setActiveGatewayMode(null);
    initializedPaymentKey.current = nextCreditSale
      ? null
      : `${paymentModeKey}:${totalMinor}`;
    setValidationError(null);
    checkout.clearError();
  }

  async function applyDeliveryCharge() {
    if (validationPending) return;
    if (!deliveryChargeItem || !onApplyDeliveryCharge) return;
    const amountMinor = parsePaymentAmount(
      displayedDeliveryChargeAmount,
      precision,
    );
    if (amountMinor === null) {
      setDeliveryChargeError(
        `Enter a valid delivery charge using up to ${precision} decimal places.`,
      );
      return;
    }
    setDeliveryChargeError(null);
    setIsApplyingDeliveryCharge(true);
    const applied = await onApplyDeliveryCharge(
      deliveryChargeItem,
      amountMinor / currencyScale(precision),
    );
    if (!applied) {
      setDeliveryChargeError(
        "Could not update the delivery charge. Try again.",
      );
    } else {
      setAppliedDeliveryChargeAmount(minorUnitsToInput(amountMinor, precision));
    }
    setIsApplyingDeliveryCharge(false);
  }

  async function applyLoyaltyPoints(points: number) {
    if (validationPending) return;
    if (points < 0 || points > maximumLoyaltyPoints) {
      setLoyaltyError(
        `Enter between 1 and ${maximumLoyaltyPoints.toLocaleString()} points.`,
      );
      return;
    }
    setLoyaltyError(null);
    setIsApplyingLoyalty(true);
    try {
      const loyaltyPreview = await preview.previewLoyalty(Math.floor(points));
      const validatedPoints = Math.floor(loyaltyPreview.loyalty_points ?? 0);
      const validatedInvoiceTotal =
        loyaltyPreview.totals.rounded_total ??
        loyaltyPreview.totals.grand_total ??
        0;
      const validatedPayableMinor = totalToMinorUnits(
        Math.max(
          validatedInvoiceTotal - (loyaltyPreview.loyalty_amount ?? 0),
          0,
        ),
        precision,
      );
      setLoyaltyPoints(validatedPoints);
      setLoyaltyInput(validatedPoints ? String(validatedPoints) : "");
      setPaymentAmounts(
        isCreditSale
          ? Object.fromEntries(
              paymentModes.map((mode) => [mode.mode_of_payment, ""]),
            )
          : createInitialPaymentAmounts(
              manualModes,
              validatedPayableMinor,
              precision,
            ),
      );
      setGatewayLinks({});
      setActiveGatewayMode(null);
      initializedPaymentKey.current = isCreditSale
        ? null
        : `${paymentModeKey}:${validatedPayableMinor}`;
    } catch (error) {
      setLoyaltyError(
        error instanceof Error
          ? error.message
          : "Unable to validate loyalty redemption.",
      );
    } finally {
      setIsApplyingLoyalty(false);
    }
  }

  function requestSubmit() {
    if (getPendingCheckoutUploads()) return;
    if (submissionInProgressRef.current || checkout.isSubmitting || clearingRef.current) return;
    if (validationPending || isHolding || isApplyingDeliveryCharge || isApplyingLoyalty || !items.length) return;
    setValidationAttempted(true);
    setValidationError(null);
    checkout.clearError();
    if (!transactionAvailable) {
      setValidationError("Your POS shift or profile is being verified. Wait for confirmation before submitting.");
      return;
    }
    if (!profile) {
      setValidationError(
        "Could not load your POS profile. Return to the cart and try again.",
      );
      return;
    }
    if (profile.shipping_address_required?.[transactionDoctype] && !shippingAddressName) {
      setValidationError("This customer needs an address before you can continue. Add a primary address to the customer, or ask your manager to add one.");
      reveal("shipping");
      return;
    }
    if (requiredCheckoutField) {
      // Address selection is handled in the cart, not the additional fields.
      setInvalidCheckoutField(requiredCheckoutField.fieldname);
      reveal(`field:${requiredCheckoutField.fieldname}`);
      setValidationError(
        `${requiredCheckoutField.label} is required before checkout.`,
      );
      return;
    }
    if (isInvoice && (preview.isLoading || preview.error || !preview.data)) {
      setValidationError(
        preview.error || "Waiting for the server to calculate this sale.",
      );
      return;
    }
    if (isCreditSale && !dueDate) {
      setValidationError("Select a due date for this credit sale.");
      reveal("due-date");
      return;
    }
    if (isCreditSale && (allocation.allocatedMinor !== 0 || hasProtectedGatewayPayment)) {
      setValidationError("Credit sales cannot collect payments at checkout. Resolve the existing payment before continuing.");
      return;
    }
    if (isCreditSale && dueDate < postingDate) {
      reveal("due-date");
      setValidationError(
        "The credit sale due date cannot be before the posting date.",
      );
      return;
    }
    if (!isInvoice && (!deliveryDate || deliveryDate < today())) {
      reveal("delivery-date");
      setValidationError(
        "The Sales Order delivery date cannot be before today.",
      );
      return;
    }
    if (deliveryChargeDirty) {
      setValidationError(
        "Apply the delivery charge change before submitting this sale.",
      );
      return;
    }
    if (
      !isInvoice &&
      allowsSalesOrderAdvancePayments &&
      allocation.hasInvalidAmount
    ) {
      setValidationError(
        "Enter valid advance-payment amounts using the configured currency precision.",
      );
      return;
    }
    if (!isInvoice && hasSalesOrderAdvanceOverpayment) {
      setValidationError(
        "Sales Order advance payments cannot exceed the order total.",
      );
      return;
    }
    if (hasMissingPaymentReference) {
      reveal(`reference:${missingReferenceMode}`);
      referenceInputs.current[missingReferenceMode!]?.focus();
      setValidationError(
        `Enter the transaction reference for ${missingReferenceMode}.`,
      );
      return;
    }
    if (hasUnverifiedGatewayPayment) {
      setValidationError(
        "Verify the selected gateway payment before completing this sale.",
      );
      return;
    }
    if (isInvoice) {
      if (totalMinor > 0 && !paymentModes.length) {
        setValidationError(
          "No payment mode is configured for this POS profile.",
        );
        return;
      }
      if (allocation.hasInvalidAmount) {
        setValidationError(
          "Enter valid payment amounts using the configured currency precision.",
        );
        return;
      }
      if (hasNonCashOverpayment) {
        setValidationError(
          "Electronic payments cannot exceed the invoice total.",
        );
        return;
      }
      if (
        !isCreditSale &&
        !canCompletePaymentAllocation(
          allocation,
          totalMinor,
          Boolean(profile.allow_partial_payment),
        )
      ) {
        setValidationError(
          profile.allow_partial_payment
            ? "Allocate a payment amount greater than zero."
            : `Payment must cover ${formatCurrency(total, currency, precision)}.`,
        );
        return;
      }
      if (!isLoyaltySelectionValid) {
        setValidationError(
          "The available loyalty balance changed. Apply a valid number of points again.",
        );
        return;
      }
    }

    Keyboard.dismiss();
    void submit();
  }

  async function holdCheckout() {
    if (getPendingCheckoutUploads()) return;
    if (validationPending) return;
    if (!onHold || isHolding) return;
    setHoldError(null);
    setIsHolding(true);
    try {
      const held = await onHold();
      if (held) onBack();
    } catch (error) {
      setHoldError(
        error instanceof Error ? error.message : "Could not hold this sale.",
      );
    } finally {
      setIsHolding(false);
    }
  }

  async function submit() {
    if (getPendingCheckoutUploads()) return;
    if (!profile || !transactionAvailable || submissionInProgressRef.current) return;
    submissionInProgressRef.current = true;
    try {
      const result = await checkout.submit({
        checkoutFields: Object.fromEntries(Object.entries(checkoutFieldValues).filter(([field]) => !["shipping_address_name", "shipping_address"].includes(field))),
        customer: saleCustomer?.customer,
        deliveryDate: !isInvoice ? deliveryDate : undefined,
        dueDate: isCreditSale ? dueDate : undefined,
        isCreditSale,
        items,
        loyaltyPoints: appliedLoyaltyPoints || undefined,
        orderType,
        payments:
          !isCreditSale && (isInvoice || allowsSalesOrderAdvancePayments) ? paymentInputs : [],
        posProfile: profile.name,
        priceList,
        salesperson: salesperson?.name,
        salespersonToken: salesperson?.token,
        shippingAddressName: shippingAddressName || undefined,
        sourceInvoice,
        taxId: isWalkinCustomer ? receiptTaxId ?? (checkoutTaxId.trim() || undefined) : undefined,
        workflowAction: sourceInvoice ? undefined : initialWorkflowAction,
      });
      if (result) onComplete(result);
    } finally {
      submissionInProgressRef.current = false;
    }
  }

  const submissionLabel = isInvoice ? "sales invoice" : "sales order";
  const checkoutTitle = isEditingWorkflowDraft
    ? isInvoice ? "Edit invoice" : "Edit order"
    : sourceInvoice ? "Continue checkout" : isInvoice ? "Checkout" : "Submit order";
  const submissionActionLabel = isEditingWorkflowDraft
    ? `Save ${isInvoice ? "invoice" : "order"} changes`
    : isInvoice ? "Complete sale" : "Complete Order";
  const submissionProgressLabel = isEditingWorkflowDraft
    ? `Saving ${submissionLabel} changes…`
    : `Submitting ${submissionLabel}…`;
  const customerName = saleCustomer?.customerName || "Walk-in customer";
  const exitBlocked = pendingAttachmentUploads > 0 || checkout.isSubmitting || isHolding || clearing || startingGateway || gatewayPayment.isWorking || hasProtectedGatewayPayment;
  const returnToCart = useCallback(() => {
    if (exitBlocked) {
      toast.warning("Finish or resolve the current payment before leaving checkout.");
      return;
    }
    onBack();
  }, [exitBlocked, onBack, toast]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      returnToCart();
      return true;
    });
    return () => subscription.remove();
  }, [returnToCart]);
  async function clearCheckout(token?: string) {
    if (!onClear || exitBlocked || clearingRef.current) return;
    clearingRef.current = true;
    setClearing(true);
    try { await onClear(token); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Clear was not confirmed. Your cart is still here."); }
    finally { clearingRef.current = false; setClearing(false); }
  }
  // AppShell owns the device safe-area inset; do not apply it twice here.
  const CheckoutFooter = KeyboardStickyView;
  const invoiceSummary = (
    <CheckoutSection title="Invoice summary" subtitle={`${customerName} · ${items.length} items`} alwaysOpen={wide}>
      <View testID="checkout-summary" style={{ gap: spacing.sm }}>
          {isInvoice && preview.data ? (
            <>
              <View style={styles.summaryItems}>
                {preview.data.items.map((item) => (
                  <SummaryRow
                    key={item.row_name || item.item_code}
                    label={`${item.qty} × ${item.item_name}`}
                    value={formatCurrency(item.amount, currency, precision)}
                  />
                ))}
              </View>
              <View style={styles.summaryDivider} />
              <SummaryRow
                label="Subtotal"
                value={formatCurrency(netTotal, currency, precision)}
              />
              {(preview.data.taxes ?? []).map((tax, index) => (
                <SummaryRow
                  key={`${tax.account_head || tax.description || "tax"}-${index}`}
                  label={taxLabel(
                    tax.description,
                    tax.account_head,
                    tax.rate,
                  )}
                  value={formatCurrency(
                    tax.tax_amount ?? 0,
                    currency,
                    precision,
                  )}
                />
              ))}
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Grand total</Text>
                <Text style={styles.totalValue}>
                  {formatCurrency(grandTotal, currency, precision)}
                </Text>
              </View>
              {roundedTotal !== undefined && roundedTotal !== grandTotal ? (
                <SummaryRow
                  label="Rounded total"
                  value={formatCurrency(roundedTotal, currency, precision)}
                />
              ) : null}
              {loyaltyAmount ? (
                <>
                  <SummaryRow
                    label="Loyalty redemption"
                    value={`−${formatCurrency(loyaltyAmount, currency, precision)}`}
                  />
                  <SummaryRow
                    label="Amount payable"
                    value={formatCurrency(total, currency, precision)}
                  />
                </>
              ) : null}
              <SummaryRow
                label="Paid"
                value={formatCurrency(paidAmount, currency, precision)}
              />
              <SummaryRow
                label={checkoutBalanceLabel}
                value={formatCurrency(
                  checkoutBalanceAmount,
                  currency,
                  precision,
                )}
              />
            </>
          ) : (
            <>
              <View style={styles.summaryItems}>
                {items.map((item) => (
                  <SummaryRow
                    key={item.item_code}
                    label={`${item.qty} × ${item.item_name}`}
                    value={formatCurrency(
                      item.amount ?? item.qty * item.rate,
                      currency,
                      precision,
                    )}
                  />
                ))}
              </View>
              <View style={styles.summaryDivider} />
              <SummaryRow
                label="Estimated total"
                value={formatCurrency(subtotal, currency, precision)}
              />
              <Text style={styles.cardHint}>
                Final taxes and totals will be confirmed when the Sales Order is{" "}
                {isEditingWorkflowDraft ? "saved" : "submitted"}.
              </Text>
              <SummaryRow
                label="Advance paid"
                value={formatCurrency(paidAmount, currency, precision)}
              />
              <SummaryRow
                label={isPaymentOverpaid ? "Cash change" : "Estimated balance"}
                value={formatCurrency(
                  checkoutBalanceAmount,
                  currency,
                  precision,
                )}
              />
            </>
          )}

      </View>
    </CheckoutSection>
  );


  if (bootstrap.isLoading) {
    return (
      <View style={styles.state}>
        <Text style={styles.stateText}>
          Confirming current prices and stock…
        </Text>
      </View>
    );
  }

  if (bootstrap.error) {
    return (
      <View style={styles.state}>
        <Text style={styles.errorText}>{bootstrap.error || preview.error}</Text>
        <Pressable
          accessibilityLabel="Back to cart"
          onPress={returnToCart}
          style={styles.backToCartButton}
        >
          <Text style={styles.backToCartLabel}>Back to cart</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <PosFixedPageHeader>
        <View style={styles.header}>
          <Pressable
            accessibilityLabel="Back to cart"
            disabled={exitBlocked}
            onPress={returnToCart}
            style={styles.backButton}
          >
            <MaterialCommunityIcons
              color={palette.onSurface}
              name="arrow-left"
              size={22}
            />
          </Pressable>
          <View style={styles.heading}>
            <Text style={styles.title}>{checkoutTitle}</Text>
            <Text style={styles.subtitle}>
              {sourceInvoice?.name || (isInvoice ? "Invoice #Draft" : "Sales Order #Draft")}
            </Text>
          </View>
        </View>
      </PosFixedPageHeader>
      <View style={styles.checkoutColumns}>
      <KeyboardAwareFormScroll
        ref={scrollRef}
        bottomOffset={footerHeight + spacing.sm}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        style={styles.scrollView}
      >
        <View style={styles.overview}>
          <View style={styles.payableRow}>
            <Text style={styles.cardHint}>{validationPending ? "Estimated total" : "Total payable"}</Text>
            <Text style={styles.payableValue}>{formatCurrency(total, currency, precision)}</Text>
          </View>
          <View style={styles.paymentSummaryRow}>
            <PaymentSummary label="Allocated" value={formatCurrency(allocation.allocatedMinor / currencyScale(precision), currency, precision)} />
            <PaymentSummary label={isInvoice ? paymentBalanceLabel : "Order balance"}
              value={formatCurrency(Math.abs(allocation.remainingMinor) / currencyScale(precision), currency, precision)} />
          </View>
          {!validationPending && paymentStatus !== "Fully allocated" && <Text accessibilityLiveRegion="polite" style={[styles.cardHint, hasUnverifiedGatewayPayment && { color: palette.warning }]}>{paymentStatus}</Text>}
        </View>
        {validationPending ? (
          <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={styles.previewRefreshing}>
            {preview.error || "Confirming prices and stock… Payment actions will be available when validation finishes."}
          </Text>
        ) : null}
        {validationAttempted && profile?.shipping_address_required?.[transactionDoctype] && !shippingAddressName ? (
          <View ref={targetRef("shipping")} collapsable={false} style={{ gap: spacing.xs }}>
            <Text accessibilityRole="alert" style={styles.errorText}>Add a primary address to this customer, or ask your manager to add one.</Text>
            {profile.show_shipping_address ? <Pressable accessibilityRole="button" disabled={exitBlocked} onPress={onBack} style={styles.datePickerButton}>
              <Text style={{ color: palette.primary }}>Choose address in cart</Text>
            </Pressable> : null}
          </View>
        ) : null}
        {sourceInvoice ? (
          <Text style={styles.restoredDraftHint}>
            {isEditingWorkflowDraft
              ? `Editing ${submissionLabel} ${sourceInvoice.name}.`
              : `Continuing draft ${submissionLabel} ${sourceInvoice.name}. Your cart will be saved to this document before checkout.`}
          </Text>
        ) : null}

        {!isInvoice ? (
          <View ref={targetRef("delivery-date")} collapsable={false} style={styles.card}>
            <Text style={styles.cardTitle}>Enter delivery date</Text>
            <Pressable
              accessibilityLabel="Choose Sales Order delivery date"
              onPress={() => setIsDeliveryDatePickerVisible(true)}
              accessibilityHint={validationAttempted && invalidDeliveryDate ? "Choose today or a later date." : undefined}
              style={[styles.deliveryDateSelector, validationAttempted && invalidDeliveryDate && { borderColor: palette.error }]}
            >
              <View style={styles.deliveryDateText}>
                <Text style={styles.deliveryDateTitle}>
                  {formatDate(deliveryDate)}
                </Text>
              </View>
              <MaterialCommunityIcons
                color={palette.onSurfaceMuted}
                name="calendar-month-outline"
                size={22}
              />
            </Pressable>
            {validationAttempted && invalidDeliveryDate ? <Text accessibilityRole="alert" style={styles.errorText}>Choose today or a later date.</Text> : null}
            {isDeliveryDatePickerVisible ? (
              <DateTimePicker
                minimumDate={dateFromInput(today())}
                mode="date"
                negativeButton={{ label: "Cancel" }}
                onDismiss={() => setIsDeliveryDatePickerVisible(false)}
                onValueChange={(_event, selectedDate) => {
                  setDeliveryDate(dateInputValue(selectedDate));
                  setValidationError(null);
                  setIsDeliveryDatePickerVisible(false);
                }}
                positiveButton={{ label: "Select" }}
                testID="sales-order-delivery-date-picker"
                value={dateFromInput(deliveryDate)}
              />
            ) : null}
          </View>
        ) : null}


        {isInvoice && customerLoyalty.data?.enrolled ? (
          <View style={styles.card}>
            <View style={styles.loyaltyHeading}>
              <MaterialCommunityIcons
                color={palette.primary}
                name="star-circle-outline"
                size={22}
              />
              <View style={styles.heading}>
                <Text style={styles.cardTitle}>Loyalty redemption</Text>
                <Text style={styles.cardHint}>
                  {availableLoyaltyPoints.toLocaleString()} points available ·{" "}
                  {formatCurrency(
                    customerLoyalty.data.redemption_value ?? 0,
                    customerLoyalty.data.currency || currency,
                    precision,
                  )}
                </Text>
              </View>
            </View>
            <MobileField label={<Text style={styles.fieldLabel}>Points to redeem</Text>}>
<View style={styles.loyaltyInputRow}>
              <TextInput
                accessibilityLabel="Loyalty points to redeem"
                editable
                inputMode="numeric"
                keyboardType="number-pad"
                onChangeText={setLoyaltyInput}
                placeholder="Enter points"
                placeholderTextColor={palette.onSurfaceMuted}
                style={[styles.input, styles.loyaltyInput]}
                value={loyaltyInput}
              />
              <Pressable
                accessibilityLabel="Redeem maximum loyalty points"
                disabled={
                  validationPending || !maximumLoyaltyPoints || isApplyingLoyalty
                }
                onPress={() => void applyLoyaltyPoints(maximumLoyaltyPoints)}
                style={[
                  styles.secondaryButton,
                  (!maximumLoyaltyPoints || isApplyingLoyalty) &&
                    styles.secondaryButtonDisabled,
                ]}
              >
                <Text style={styles.secondaryButtonLabel}>Maximum</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Apply loyalty points"
                disabled={
                  validationPending || Boolean(loyaltyInputError) ||
                  !loyaltyInputPoints ||
                  isApplyingLoyalty
                }
                onPress={() => void applyLoyaltyPoints(loyaltyInputPoints || 0)}
                style={[
                  styles.secondaryButton,
                  (Boolean(loyaltyInputError) ||
                    !loyaltyInputPoints ||
                    isApplyingLoyalty) &&
                    styles.secondaryButtonDisabled,
                ]}
              >
                {isApplyingLoyalty ? (
                  <ActivityIndicator color={palette.onSurface} size="small" />
                ) : (
                  <Text style={styles.secondaryButtonLabel}>Apply</Text>
                )}
              </Pressable>
            </View>
</MobileField>
            {loyaltyInputError ? (
              <Text style={styles.errorText}>
                Enter between 1 and {maximumLoyaltyPoints.toLocaleString()}{" "}
                points.
              </Text>
            ) : null}
            {loyaltyError ? (
              <Text style={styles.errorText}>{loyaltyError}</Text>
            ) : null}
            {!isLoyaltySelectionValid ? (
              <Text style={styles.errorText}>
                The available balance changed. Apply a valid number of points
                again.
              </Text>
            ) : null}
            {appliedLoyaltyPoints ? (
              <View style={styles.loyaltyAppliedRow}>
                <Text style={styles.cardHint}>
                  Applied: {appliedLoyaltyPoints.toLocaleString()} points ·{" "}
                  {formatCurrency(loyaltyAmount, currency, precision)}
                </Text>
                <Pressable
                  accessibilityLabel="Remove loyalty redemption"
                  disabled={validationPending || isApplyingLoyalty}
                  onPress={() => void applyLoyaltyPoints(0)}
                >
                  <Text style={styles.loyaltyRemoveLabel}>Remove</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}


        {isInvoice || allowsSalesOrderAdvancePayments ? (
          <View style={[styles.card, !wide && styles.paymentWorkspace, isCreditSale && styles.secondaryButtonDisabled]} testID="checkout-payment-methods">
            <Text style={styles.cardTitle}>
              {isInvoice ? "Payment methods" : "Sales Order advance payment"}
            </Text>
            {!isCreditSale && wide && isInvoice && <Text style={styles.cardHint}>
              Tap a payment mode to allocate the full balance, or enter amounts to split the payment.
            </Text>}
            {manualModes.length ? (
              <View style={styles.paymentModes}>
                {manualModes.map((mode) => {
                  const amount = paymentAmounts[mode.mode_of_payment] ?? "";
                  const amountMinor = parsePaymentAmount(amount, precision);
                  const needsReference = Boolean(
                    mode.requires_reference && amountMinor && amountMinor > 0,
                  );
                  const reference = paymentReferences[mode.mode_of_payment];
                  const isAll =
                    amount === minorUnitsToInput(totalMinor, precision) &&
                    manualModes.every(
                      (other) =>
                        other.mode_of_payment === mode.mode_of_payment ||
                        !paymentAmounts[other.mode_of_payment],
                    );
                  return (
                    <View key={mode.mode_of_payment} style={styles.paymentMode}>
                      <CheckoutPaymentControl mode={mode.mode_of_payment} amount={amount} currency={currency}
                        disabled={isCreditSale || validationPending} selected={isAll} placeholder={minorUnitsToInput(0, precision)}
                        onChange={value => setPaymentAmount(mode.mode_of_payment, value)}
                        onAllocate={() => selectPaymentMode(mode.mode_of_payment)} />
                      {needsReference ? (
                        <View ref={targetRef(`reference:${mode.mode_of_payment}`)} collapsable={false} style={styles.paymentReference}>
                          <MobileField label={<Text style={styles.fieldLabel}>
                            Transaction reference
                          </Text>}>
<TextInput
                            ref={input => { referenceInputs.current[mode.mode_of_payment] = input; }}
                            accessibilityLabel={`${mode.mode_of_payment} transaction reference`}
                            autoCapitalize="characters"
                            onChangeText={(referenceNo) =>
                              setPaymentReferenceNo(
                                mode.mode_of_payment,
                                referenceNo,
                              )
                            }
                            placeholder="Receipt or transaction number"
                            placeholderTextColor={palette.onSurfaceMuted}
                            accessibilityHint={validationAttempted && !reference?.referenceNo.trim() ? "Enter the transaction reference." : undefined}
                            style={[styles.input, validationAttempted && !reference?.referenceNo.trim() && { borderColor: palette.error }]}
                            value={reference?.referenceNo ?? ""}
                          />
</MobileField>
                          {validationAttempted && !reference?.referenceNo.trim() ? <Text accessibilityRole="alert" style={styles.errorText}>Enter the transaction reference.</Text> : null}
                          <MobileField label={<Text style={styles.fieldLabel}>
                            Transaction date
                          </Text>}>
<Pressable
                            accessibilityLabel={`Choose ${mode.mode_of_payment} transaction date`}
                            onPress={() =>
                              setReferenceDateMode(mode.mode_of_payment)
                            }
                            style={styles.datePickerButton}
                          >
                            <MaterialCommunityIcons
                              color={palette.onSurfaceMuted}
                              name="calendar-month-outline"
                              size={20}
                            />
                            <Text style={styles.datePickerButtonLabel}>
                              {formatDate(reference?.referenceDate || today())}
                            </Text>
                          </Pressable>
</MobileField>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : gatewayModes.length ? null : (
              <Text style={isInvoice ? styles.errorText : styles.cardHint}>
                {isInvoice
                  ? "No manual payment mode is configured for this POS profile."
                  : "No manual payment mode is configured, so this Sales Order will be submitted without an advance."}
              </Text>
            )}
            {gatewayModes.length ? (
              <View style={styles.gatewayModes}>
                <Text style={styles.fieldLabel}>Gateway payments</Text>
                {gatewayModes.map((mode) => {
                  const link = gatewayLinks[mode.mode_of_payment];
                  const isVerified = isSuccessfulGatewayPayment(link);
                  return (
                    <View key={mode.mode_of_payment} style={styles.paymentMode}>
                    <View style={styles.paymentModeRow}>
                    <Pressable accessibilityLabel={`${mode.mode_of_payment} amount`}
                      accessibilityState={{ disabled: isCreditSale || validationPending }} disabled={isCreditSale || validationPending}
                      onPress={() => openGatewayPayment(mode)} style={styles.paymentAmountWrap}>
                      <Text numberOfLines={1} style={styles.paymentBorderLabel}>{mode.mode_of_payment}</Text>
                      <Text style={styles.currencyPrefix}>{currency}</Text>
                      <Text style={styles.paymentAmountInput}>{paymentAmounts[mode.mode_of_payment] || minorUnitsToInput(0, precision)}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`Pay with ${mode.mode_of_payment}`}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: isCreditSale }}
                      disabled={isCreditSale || validationPending}
                      onPress={() => openGatewayPayment(mode)}
                      style={[
                        styles.paymentModeButton,
                        isVerified && styles.gatewayModeButtonVerified,
                      ]}
                    >
                      <MaterialCommunityIcons color={palette.onSurface} name="check" size={20} />
                    </Pressable>
                    </View>
                    {link && <Text style={[styles.cardHint, isVerified && { color: palette.success }]}>
                          {isVerified
                            ? `Verified · ${formatCurrency(link?.amount ?? 0, currency, precision)}`
                            : link
                              ? `Awaiting confirmation · ${link.status}`
                              : "Tap to start a secure payment"}
                    </Text>}
                    </View>
                  );
                })}
              </View>
            ) : null}
            {hasMissingPaymentReference ? (
              <Text style={styles.errorText}>
                A transaction reference is required for {missingReferenceMode}.
              </Text>
            ) : null}
            {hasUnverifiedGatewayPayment ? (
              <Text style={styles.errorText}>
                Verify the selected gateway payment to continue. Checkout
                unlocks after confirmation.
              </Text>
            ) : null}
            {isInvoice && hasNonCashOverpayment ? (
              <Text style={styles.errorText}>
                Only cash can exceed the total and return change.
              </Text>
            ) : null}
            {hasSalesOrderAdvanceOverpayment ? (
              <Text style={styles.errorText}>
                An advance cannot exceed the Sales Order total.
              </Text>
            ) : null}
            {referenceDateMode ? (
              <DateTimePicker
                maximumDate={dateFromInput(today())}
                mode="date"
                negativeButton={{ label: "Cancel" }}
                onDismiss={() => setReferenceDateMode(null)}
                onValueChange={(_event, selectedDate) => {
                  setPaymentReferenceDate(
                    referenceDateMode,
                    dateInputValue(selectedDate),
                  );
                  setReferenceDateMode(null);
                }}
                positiveButton={{ label: "Select" }}
                testID={`payment-reference-date-picker-${referenceDateMode}`}
                value={dateFromInput(
                  paymentReferences[referenceDateMode]?.referenceDate ||
                    today(),
                )}
              />
            ) : null}
          </View>
        ) : null}


        {isInvoice && (
          <>
            {canUseCredit ? (
              <View style={styles.creditSaleSection}>
                <View style={styles.creditSaleRow}>
                  <View style={styles.creditSaleText}>
                    <Text style={styles.creditSaleLabel}>Credit sale</Text>
                  </View>
                  <Switch
                    accessibilityLabel="Enable credit sale"
                    accessibilityRole="switch"
                    accessibilityState={{ checked: isCreditSale }}
                    disabled={profile?.lock_sale_type || validationPending || checkout.isSubmitting || isHolding || clearing || startingGateway || gatewayPayment.isWorking || (!isCreditSale && hasProtectedGatewayPayment)}
                    onValueChange={setSaleType}
                    thumbColor={palette.onSurface}
                    trackColor={{
                      false: palette.border,
                      true: palette.primary,
                    }}
                    value={isCreditSale}
                  />
                </View>
                {isCreditSale ? (
                  <View ref={targetRef("due-date")} collapsable={false}>
                    <MobileField label={<Text style={styles.fieldLabel}>Payment due date</Text>}>
<Pressable
                      accessibilityLabel="Choose credit sale due date"
                      onPress={() => setIsDueDatePickerVisible(true)}
                      accessibilityHint={validationAttempted && invalidDueDate ? "Choose the posting date or a later date." : undefined}
                      style={[styles.datePickerButton, validationAttempted && invalidDueDate && { borderColor: palette.error }]}
                    >
                      <MaterialCommunityIcons
                        color={palette.onSurfaceMuted}
                        name="calendar-month-outline"
                        size={20}
                      />
                      <Text style={styles.datePickerButtonLabel}>
                        {formatDate(dueDate)}
                      </Text>
                    </Pressable>
</MobileField>
                    {validationAttempted && invalidDueDate ? <Text accessibilityRole="alert" style={styles.errorText}>Choose the posting date or a later date.</Text> : null}
                    {isDueDatePickerVisible ? (
                      <DateTimePicker
                        minimumDate={dateFromInput(postingDate)}
                        mode="date"
                        negativeButton={{ label: "Cancel" }}
                        onDismiss={() => setIsDueDatePickerVisible(false)}
                        onValueChange={(_event, selectedDate) => {
                          setDueDate(dateInputValue(selectedDate));
                          setValidationError(null);
                          setIsDueDatePickerVisible(false);
                        }}
                        positiveButton={{ label: "Select" }}
                        value={dateFromInput(dueDate)}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        )}

        {(receiptTaxId !== undefined || isWalkinCustomer || deliveryChargeEnabled || profile?.checkout_fields?.some(field => field.doctype === transactionDoctype)) && (
        <CheckoutSection title="Additional invoice details" alwaysOpen={wide}
          forceOpen={Boolean(requiredCheckoutField || invalidCheckoutField || deliveryChargeError || checkout.error)}>
        {receiptTaxId !== undefined ? (
          <Text style={styles.cardHint}>{receiptTaxId ? "Receipt KRA PIN: "+receiptTaxId : "Receipt without KRA PIN"}</Text>
        ) : isWalkinCustomer ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Transaction Tax ID</Text>
            <Text style={styles.cardHint}>
              Optionally add the walk-in customer’s PIN or Tax ID to this
              transaction.
            </Text>
            <MobileField label={<Text style={styles.fieldLabel}>Customer Tax ID</Text>}>
<TextInput
              accessibilityLabel="Customer Tax ID"
              autoCapitalize="characters"
              maxLength={140}
              onChangeText={setCheckoutTaxId}
              placeholder={
                saleCustomer?.taxId || "PIN / Tax ID for this receipt"
              }
              placeholderTextColor={palette.onSurfaceMuted}
              style={styles.input}
              value={checkoutTaxId}
            />
</MobileField>
          </View>
        ) : null}

        {deliveryChargeEnabled ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Add delivery charges</Text>
            <View style={styles.deliveryDateSelector}>
              <Text style={styles.currencyPrefix}>{currency}</Text>
              <TextInput
                accessibilityLabel="Delivery charge amount"
                editable={deliveryChargeCanChange && !isApplyingDeliveryCharge}
                inputMode="decimal"
                keyboardType="decimal-pad"
                onChangeText={setDeliveryChargeAmount}
                placeholder="0.00"
                placeholderTextColor={palette.onSurfaceMuted}
                style={styles.deliveryChargeInput}
                value={displayedDeliveryChargeAmount}
              />
              <Pressable
                accessibilityLabel="Apply delivery charge"
                disabled={validationPending || !deliveryChargeCanChange || isApplyingDeliveryCharge}
                onPress={() => void applyDeliveryCharge()}
                style={[
                  styles.secondaryButton,
                  (!deliveryChargeCanChange || isApplyingDeliveryCharge) &&
                    styles.secondaryButtonDisabled,
                ]}
              >
                {isApplyingDeliveryCharge ? (
                  <ActivityIndicator color={palette.onSurface} size="small" />
                ) : (
                  <Text style={styles.secondaryButtonLabel}>Apply</Text>
                )}
              </Pressable>
            </View>
            {deliveryChargeError ? (
              <Text style={styles.errorText}>{deliveryChargeError}</Text>
            ) : null}
          </View>
        ) : null}

        <PosCheckoutFieldsCard
          disabled={checkout.isSubmitting}
          fields={profile?.checkout_fields?.filter(field => !["shipping_address_name", "shipping_address"].includes(field.fieldname))}
          invalidFieldname={invalidCheckoutField}
          validationAttempted={validationAttempted}
          fieldRef={fieldname => targetRef(`field:${fieldname}`)}
          onChange={(fieldname, value) =>
            {
              setCheckoutFieldValues((current) => ({
                ...current,
                [fieldname]: value,
              }));
              if (fieldname === invalidCheckoutField) {
                setInvalidCheckoutField(undefined);
                setValidationError(null);
              }
            }
          }
          transactionDoctype={transactionDoctype}
          values={checkoutFieldValues}
        />
        </CheckoutSection>)}
        {!wide && invoiceSummary}
      </KeyboardAwareFormScroll>
      {wide && <KeyboardAwareFormScroll style={styles.summaryPane} contentContainerStyle={{ padding: spacing.md }}>{invoiceSummary}</KeyboardAwareFormScroll>}
      </View>

      <CheckoutFooter
        offset={{ closed: 0, opened: insets.bottom }}
        onLayout={event => setFooterHeight(event.nativeEvent.layout.height)}
        style={[
          styles.checkoutFooter,
          !isInvoice && styles.orderCheckoutFooter,
        ]}
        testID="checkout-actions"
      >
        {validationError || (checkout.error && !checkout.isRequiredFieldError) ? (
          <Text style={styles.errorText}>
            {validationError || checkout.error}
          </Text>
        ) : null}
        {holdError ? <Text style={styles.errorText}>{holdError}</Text> : null}
        <View
          style={[
            styles.checkoutActions,
            !isInvoice && styles.orderCheckoutActions,
          ]}
        >
          <View style={styles.secondaryActions}>
          {onHold && isInvoice ? (
            <Pressable
              accessibilityLabel="Hold checkout"
              disabled={exitBlocked || validationPending}
              onPress={() => void holdCheckout()}
              style={[
                styles.holdActionButton,
                exitBlocked &&
                  styles.submitButtonDisabled,
              ]}
            >
              {isHolding ? (
                <ActivityIndicator color={palette.onSurface} size="small" />
              ) : (
                <>
                  <MaterialCommunityIcons
                    color={palette.onSurface}
                    name="pause"
                    size={18}
                  />
                  <Text style={styles.holdActionLabel}>Hold</Text>
                </>
              )}
            </Pressable>
          ) : null}
          {onClear && isInvoice ? <Pressable accessibilityRole="button" accessibilityLabel="Clear checkout"
            disabled={exitBlocked || validationPending}
            onPress={() => profile?.require_manager_pin_item_removal ? setClearApproval(true) : setClearConfirmation(true)}
            style={[styles.holdActionButton, exitBlocked && styles.submitButtonDisabled]}>
            <MaterialCommunityIcons name="trash-can-outline" size={18} color={palette.error} />
            <Text style={[styles.holdActionLabel, { color: palette.error }]}>Clear</Text>
          </Pressable> : null}
          </View>
          <Pressable
            accessibilityLabel={submissionActionLabel}
            accessibilityState={{
              disabled: submitDisabled,
            }}
            disabled={submitDisabled}
            onPress={requestSubmit}
            style={[
              styles.submitButton,
              styles.checkoutSubmitButton,
              !isInvoice && styles.orderCheckoutSubmitButton,
              submitDisabled && styles.submitButtonDisabled,
            ]}
          >
            <Text style={styles.submitButtonLabel}>
              {checkout.isSubmitting ? submissionProgressLabel : submissionActionLabel}
            </Text>
          </Pressable>
        </View>
      </CheckoutFooter>
      <ClearCartConfirmationDialog visible={clearConfirmation}
        onDismiss={() => setClearConfirmation(false)}
        onConfirm={() => { setClearConfirmation(false); void clearCheckout(); }} />
      {clearApproval && <ManagerPinApprovalDialog visible clearingCart posProfile={profile?.name}
        onDismiss={() => setClearApproval(false)}
        onApproved={token => { setClearApproval(false); void clearCheckout(token); }} />}

      <GatewayDialogFrame visible={Boolean(activeGatewayMode)} channel={activeGatewayMode?.mode_of_payment || ""}
        locked={gatewayLocked} onClose={() => setActiveGatewayMode(null)}>
          {activeGatewayMode ? (
            <>
              {startingGateway || isActiveGatewayPending || isActiveGatewayVerified ? <View style={{ gap: spacing.sm }} accessibilityLiveRegion="polite">
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                  {isActiveGatewayVerified ? <MaterialCommunityIcons name="check-circle-outline" size={20} color={palette.success} /> : <ActivityIndicator size="small" color={palette.primary} />}
                  <Text style={styles.cardTitle}>{isActiveGatewayVerified ? "Payment verified" : isActiveGatewayPending ? "Awaiting payment" : gatewayMethod === "STK" ? "Sending payment request" : "Verifying payment"}</Text>
                </View>
                <Text style={styles.gatewayAmount}>{formatCurrency(activeGatewayLink?.amount ?? (gatewayMinor || 0) / currencyScale(precision), currency, precision)}</Text>
                {isActiveGatewayVerified && activeGatewayLink?.transaction_reference && <Text style={styles.cardHint}>{activeGatewayLink.transaction_reference}</Text>}
                {isActiveGatewayPending && <Text style={styles.cardHint}>Ask the customer to confirm the prompt{gatewayPhone ? ` on •••• ${gatewayPhone.slice(-4)}` : ""}. Checking automatically.</Text>}
              </View> : <>
              <View style={styles.gatewayMethodButtons}>
                <Pressable
                  accessibilityLabel="Use STK Push"
                  accessibilityRole="tab"
                  accessibilityState={{ selected: gatewayMethod === "STK" }}
                  onPress={() => {
                    gatewayPayment.clearError();
                    setGatewayMethod("STK");
                  }}
                  style={[
                    styles.gatewayMethodButton,
                    gatewayMethod === "STK" && styles.gatewayMethodButtonActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.gatewayMethodLabel,
                      gatewayMethod === "STK" &&
                        styles.gatewayMethodLabelActive,
                    ]}
                  >
                    STK Push
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="Find C2B payment"
                  accessibilityRole="tab"
                  accessibilityState={{ selected: gatewayMethod === "C2B" }}
                  onPress={() => {
                    gatewayPayment.clearError();
                    setGatewayMethod("C2B");
                  }}
                  style={[
                    styles.gatewayMethodButton,
                    gatewayMethod === "C2B" && styles.gatewayMethodButtonActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.gatewayMethodLabel,
                      gatewayMethod === "C2B" &&
                        styles.gatewayMethodLabelActive,
                    ]}
                  >
                    C2B Payment
                  </Text>
                </Pressable>
              </View>
              <View style={{ gap: spacing.xs }}>
              <MobileField label={<Text style={[styles.fieldLabel, { marginTop: 0 }]}>Amount ({currency})</Text>}>
<TextInput accessibilityLabel="Gateway payment amount" editable={!gatewayLocked}
                inputMode="decimal" keyboardType="decimal-pad" style={[styles.input, { backgroundColor: palette.surface, fontVariant: ["tabular-nums"] }]}
                value={paymentAmounts[activeGatewayMode.mode_of_payment] || ""}
                onChangeText={amount => setPaymentAmounts(current => ({...current,[activeGatewayMode.mode_of_payment]:amount}))}/>
</MobileField>
              </View>
              {!validGatewayAmount && <Text style={styles.errorText}>Enter an amount above zero and no more than {formatCurrency(gatewayMaximum / currencyScale(precision),currency,precision)}.</Text>}
              {activeGatewayLink && <View style={{ gap: spacing.xs / 2 }} accessibilityLiveRegion="polite">
                <Text style={[styles.cardTitle, activeGatewayLink.status === "Failed" && { color: palette.error }]}>
                  {activeGatewayLink.status === "Failed" ? "Payment failed" : activeGatewayLink.status === "Expired" ? "Confirmation expired" : `Payment status: ${activeGatewayLink.status}`}
                </Text>
                <Text style={styles.cardHint}>{activeGatewayLink.status === "Expired" ? "Check the payment outcome before retrying." : "You can retry or find an existing payment."}</Text>
              </View>}
              <View style={styles.gatewayInteraction}>
                {gatewayMethod === "STK" ? (
                  <>
                    <MobileField label={<Text style={[styles.fieldLabel, { marginTop: 0 }]}>Customer phone number</Text>}>
<TextInput
                      accessibilityLabel="Gateway customer phone number"
                      ref={gatewayPhoneInput}
                      accessibilityHint={gatewayValidationAttempted && !gatewayPhone.trim() ? "Enter the customer phone number." : undefined}
                      editable={
                        !gatewayPayment.isWorking && !isActiveGatewayPending
                      }
                      inputMode="tel"
                      keyboardType="phone-pad"
                      onChangeText={setGatewayPhone}
                      placeholder="Phone number"
                      placeholderTextColor={palette.onSurfaceMuted}
                      style={[styles.input, { backgroundColor: palette.surface }, gatewayValidationAttempted && !gatewayPhone.trim() && { borderColor: palette.error }]}
                      value={gatewayPhone}
                    />
</MobileField>
                    {gatewayPhoneError ? (
                      <Text style={styles.errorText}>{gatewayPhoneError}</Text>
                    ) : null}
                    {gatewayValidationAttempted && !gatewayPhone.trim() ? <Text accessibilityRole="alert" style={styles.errorText}>Enter the customer phone number.</Text> : null}
                  </>
                ) : (
                  <>
                    <MobileField label={<Text style={[styles.fieldLabel, { marginTop: 0 }]}>
                      Reference, name or phone
                    </Text>}>
<View style={styles.c2bSearchRow}>
                      <TextInput
                        accessibilityLabel="Search C2B payments"
                        autoCapitalize="characters"
                        onChangeText={(query) => {
                          setC2bQuery(query);
                          setHasC2bSearched(false);
                        }}
                        placeholder="Search payments"
                        placeholderTextColor={palette.onSurfaceMuted}
                        style={[styles.input, styles.c2bSearchInput]}
                        value={c2bQuery}
                      />
                      <Pressable
                        accessibilityLabel="Search incoming C2B payments"
                        disabled={isC2bSearching || c2bQuery.trim().length < 3}
                        onPress={() => void searchC2BGatewayPayments()}
                        style={[
                          styles.secondaryButton,
                          { flex: 0, minWidth: 44 },
                          (isC2bSearching || c2bQuery.trim().length < 3) &&
                            styles.secondaryButtonDisabled,
                        ]}
                      >
                        {isC2bSearching ? (
                          <ActivityIndicator
                            color={palette.onSurface}
                            size="small"
                          />
                        ) : (
                          <MaterialCommunityIcons name="magnify" size={20} color={palette.onSurface} />
                        )}
                      </Pressable>
                    </View>
</MobileField>
                    {!hasC2bSearched && c2bQuery.trim().length < 3 && <Text style={styles.cardHint}>Enter at least 3 characters.</Text>}
                    {c2bResults.length ? (
                      <View style={styles.c2bResults}>
                        {c2bResults.map((payment) => {
                          const amountMatches =
                            totalToMinorUnits(payment.amount, precision) ===
                            (parsePaymentAmount(
                              paymentAmounts[
                                activeGatewayMode.mode_of_payment
                              ] || "",
                              precision,
                            ) || 0);
                          return (
                            <Pressable
                              accessibilityLabel={`Attach C2B payment ${payment.transaction_id}`}
                              disabled={
                                !amountMatches || !validGatewayAmount || gatewayLocked
                              }
                              key={payment.name}
                              onPress={() =>
                                void startGateway(() => attachC2BGatewayPayment(payment))
                              }
                              style={[
                                styles.c2bPayment,
                                !amountMatches && styles.c2bPaymentDisabled,
                              ]}
                            >
                              <View style={styles.gatewayModeText}>
                                <Text style={styles.paymentModeLabel}>
                                  {payment.transaction_id}
                                </Text>
                                <Text style={styles.cardHint}>
                                  {payment.party_name || "Unknown payer"}
                                </Text>
                                {payment.party_phone && <Text style={styles.cardHint}>{payment.party_phone}</Text>}
                              </View>
                              <View style={styles.c2bAmount}>
                                <Text style={styles.paymentModeLabel}>
                                  {formatCurrency(
                                    payment.amount,
                                    payment.currency || currency,
                                    precision,
                                  )}
                                </Text>
                                {amountMatches ? <Text style={styles.gatewayVerifiedText}>Amount matches · Use payment</Text> : (
                                  <Text style={styles.errorText}>
                                    Amount does not match
                                  </Text>
                                )}
                              </View>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                    {hasC2bSearched && !isC2bSearching && !c2bResults.length ? (
                      <Text style={styles.cardHint}>
                        No matching payments found.
                      </Text>
                    ) : null}
                  </>
                )}
                {gatewayMethod === "STK" ? (
                  <Pressable
                    accessibilityLabel="Send STK payment request"
                    disabled={
                      gatewayPayment.isWorking ||
                      startingGateway ||
                      !validGatewayAmount ||
                      isActiveGatewayPending ||
                      isActiveGatewayVerified
                    }
                    onPress={() => void startGateway(initiateGatewayPayment)}
                    style={[
                      styles.submitButton,
                      (gatewayPayment.isWorking ||
                        !validGatewayAmount ||
                        isActiveGatewayPending ||
                        isActiveGatewayVerified) &&
                        styles.submitButtonDisabled,
                    ]}
                  >
                    {gatewayPayment.isWorking || isActiveGatewayPending ? (
                      <ActivityIndicator
                        color={palette.onPrimary}
                        size="small"
                      />
                    ) : (
                      <Text style={styles.submitButtonLabel}>
                        Send payment request
                      </Text>
                    )}
                  </Pressable>
                ) : null}
              </View>
              </>}
                {gatewayPayment.error && <Text style={styles.errorText}>{gatewayPayment.error}</Text>}
                {gatewayMethod === "STK" && activeGatewayLink ? (
                  <View style={styles.gatewayActions}>
                    <Pressable
                      accessibilityLabel="Check gateway payment status"
                      disabled={gatewayPayment.isWorking}
                      onPress={() => void refreshGatewayPayment()}
                      style={styles.secondaryButton}
                    >
                      <Text style={styles.secondaryButtonLabel}>
                        Check status
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Cancel gateway payment"
                      disabled={
                        gatewayPayment.isWorking ||
                        isSuccessfulGatewayPayment(
                          gatewayLinks[activeGatewayMode.mode_of_payment],
                        )
                      }
                      onPress={() => void cancelGatewayPayment()}
                      style={styles.secondaryButton}
                    >
                      <Text style={styles.secondaryButtonLabel}>
                        Cancel request
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              <CheckoutSection title="Payment details">
                <Text style={styles.cardHint}>{activeGatewayMode.payment_gateway}</Text>
              </CheckoutSection>
            </>
          ) : null}
        </GatewayDialogFrame>
      <Modal
        animationType="fade"
        onRequestClose={() => undefined}
        presentationStyle="overFullScreen"
        statusBarTranslucent
        transparent
        visible={checkout.isSubmitting}
      >
        <View
          accessibilityViewIsModal
          accessibilityLiveRegion="polite"
          style={styles.submittingOverlay}
        >
          <View accessibilityLabel="Sale submission progress" style={styles.submittingDialog}>
            <ActivityIndicator color={palette.primary} size="large" />
            <Text style={styles.submittingLabel}>{submissionProgressLabel}</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  const palette = useSellingPalette();
  const styles = createStyles(palette);
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  );
}

function PaymentSummary({ label, value }: { label: string; value: string }) {
  const palette = useSellingPalette();
  const styles = createStyles(palette);
  return (
    <View style={styles.paymentSummary}>
      <Text style={styles.paymentSummaryLabel}>{label}</Text>
      <Text style={styles.paymentSummaryValue}>
        {value}
      </Text>
    </View>
  );
}

function createStyles(palette: AppPalette, wide = false, stackedPayments = false) {
  return StyleSheet.create({
    backButton: {
      alignItems: "center",
      borderColor: palette.border,
      borderRadius: radii.pill,
      borderWidth: 1,
      height: 40,
      justifyContent: "center",
      width: 40,
    },
    backToCartButton: {
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    backToCartLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
    },
    card: {
      backgroundColor: palette.surface,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      gap: spacing.sm,
      padding: spacing.md,
    },
    cardHint: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.tiny,
      lineHeight: typography.lineHeight.body,
    },
    cardTitle: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.body,
    },
    c2bAmount: { alignItems: "flex-end", gap: 2, maxWidth: "55%" },
    c2bPayment: {
      alignItems: "center",
      borderColor: palette.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: "row",
      gap: spacing.sm,
      justifyContent: "space-between",
      padding: spacing.sm,
    },
    c2bPaymentDisabled: { opacity: 0.55 },
    c2bResults: { gap: spacing.xs },
    c2bSearchInput: { flex: 1 },
    c2bSearchRow: {
      alignItems: "stretch",
      flexDirection: "row",
      gap: spacing.sm,
    },
    content: {
      gap: wide ? spacing.md : spacing.sm,
      padding: spacing.md,
      paddingBottom: spacing.lg,
    },
    checkoutColumns: { flex: 1, flexDirection: "row" },
    summaryPane: { flex: 0.65, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: palette.border },
    overview: { gap: spacing.xs },
    payableRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: spacing.xs },
    paymentWorkspace: { borderWidth: 0, padding: 0, backgroundColor: "transparent" },
    payableValue: {
      color: palette.onSurface, fontFamily: typography.fontFamily.semibold,
      fontSize: 22, fontVariant: ["tabular-nums"],
    },
    secondaryActions: { flexDirection: "row", gap: spacing.sm, ...(wide ? { flex: 1 } : {}) },
    checkoutActions: {
      flexDirection: wide ? "row" : "column",
      gap: spacing.sm,
    },
    checkoutFooter: {
      backgroundColor: palette.surface,
      borderTopColor: palette.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      paddingBottom: spacing.sm,
    },
    orderCheckoutFooter: {
      // AppShell places the persistent navigation immediately after this
      // footer. Keep just a visual breathing room while letting the action
      // read as a floating control rather than a separate card.
      backgroundColor: "transparent",
      borderTopWidth: 0,
      paddingBottom: 10,
    },
    orderCheckoutActions: {
      justifyContent: "center",
      width: "100%",
    },
    creditSaleSection: { gap: spacing.xs },
    creditSaleLabel: { color: palette.onSurface, fontFamily: typography.fontFamily.medium, fontSize: typography.size.small },
    creditSaleRow: {
      minHeight: 44,
      alignItems: "center",
      flexDirection: "row",
      gap: spacing.md,
      justifyContent: "space-between",
    },
    creditSaleText: { flex: 1, gap: 3 },
    datePickerButton: {
      alignItems: "center",
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flexDirection: "row",
      gap: spacing.sm,
      minHeight: 48,
      paddingHorizontal: spacing.sm,
    },
    datePickerButtonLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.body,
    },
    deliveryChargeInput: {
      color: palette.onSurface,
      flex: 1,
      fontFamily: typography.fontFamily.medium,
      fontSize: typography.size.body,
      paddingVertical: 0,
    },
    errorText: {
      color: palette.error,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
      lineHeight: typography.lineHeight.body,
    },
    fieldLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
      marginTop: spacing.xs,
    },
    gatewayActions: { flexDirection: "row", gap: spacing.sm },
    gatewayInteraction: {
      gap: spacing.md,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radii.lg,
      backgroundColor: palette.surfaceContainer,
    },
    gatewayMethodButton: {
      alignItems: "center",
      backgroundColor: palette.surface,
      borderColor: "transparent",
      borderTopLeftRadius: radii.md,
      borderTopRightRadius: radii.md,
      borderWidth: 1,
      borderBottomWidth: 0,
      flex: 1,
      justifyContent: "center",
      minHeight: 48,
      paddingHorizontal: spacing.sm,
    },
    gatewayMethodButtonActive: {
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
    },
    gatewayMethodButtons: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: palette.border },
    gatewayMethodLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
      textAlign: "center",
    },
    gatewayMethodLabelActive: { color: palette.primary },
    gatewayModeButton: {
      alignItems: "center",
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flexDirection: "row",
      gap: spacing.sm,
      justifyContent: "space-between",
      minHeight: 56,
      padding: spacing.sm,
    },
    gatewayModeButtonVerified: { borderColor: palette.success },
    gatewayModeText: { flex: 1, gap: 2 },
    gatewayModes: { gap: spacing.xs },
    gatewayAmount: { color: palette.onSurface, backgroundColor: palette.surface, fontFamily: typography.fontFamily.semibold, fontSize: typography.size.heading, fontVariant: ["tabular-nums"] },
    gatewayVerifiedText: {
      color: palette.success,
      fontFamily: typography.fontFamily.medium,
      fontSize: typography.size.small,
    },
    header: { alignItems: "center", flexDirection: "row", gap: spacing.sm },
    heading: { flex: 1, gap: 2 },
    input: {
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      color: palette.onSurface,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.body,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
    },
    loyaltyAppliedRow: {
      alignItems: "center",
      flexDirection: "row",
      justifyContent: "space-between",
    },
    loyaltyHeading: {
      alignItems: "center",
      flexDirection: "row",
      gap: spacing.sm,
    },
    loyaltyInput: { flex: 1 },
    loyaltyInputRow: {
      alignItems: "stretch",
      flexDirection: "row",
      gap: spacing.xs,
    },
    loyaltyRemoveLabel: {
      color: palette.error,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
    },
    currencyPrefix: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.medium,
      fontSize: typography.size.tiny,
    },
    paymentAmountInput: {
      color: palette.onSurface,
      flex: 1,
      minWidth: 0,
      fontVariant: ["tabular-nums"],
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.body,
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.sm,
      textAlign: "right",
    },
    paymentAmountWrap: {
      alignItems: "center",
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flex: stackedPayments ? 0 : wide ? 1 : 7,
      minWidth: 0,
      flexDirection: "row",
      minHeight: 46,
      paddingLeft: spacing.sm,
    },
    paymentBorderLabel: {
      position: "absolute", top: -9, left: spacing.sm, maxWidth: "90%",
      paddingHorizontal: spacing.xs, backgroundColor: palette.surfaceContainer,
      color: palette.onSurfaceMuted, fontSize: typography.size.tiny,
      fontFamily: typography.fontFamily.medium,
    },
    paymentModeButton: {
      alignItems: "center",
      backgroundColor: palette.surfaceContainerHigh,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flex: stackedPayments ? 0 : wide ? 1 : 3,
      minWidth: 0,
      justifyContent: "center",
      minHeight: 46,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    paymentModeButtonActive: {
      backgroundColor: palette.navSelected,
      borderColor: palette.primary,
    },
    paymentModeLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: wide ? typography.size.small : typography.size.tiny,
      textAlign: "center",
    },
    paymentModeLabelActive: { color: palette.primary },
    paymentMode: { gap: spacing.sm },
    paymentModeRow: { flexDirection: stackedPayments ? "column" : "row", gap: spacing.xs },
    paymentModes: { gap: spacing.md, paddingTop: spacing.xs },
    paymentReference: { gap: spacing.xs },
    paymentSummary: { flex: 1, minWidth: 120, gap: 2 },
    paymentSummaryLabel: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.tiny,
    },
    paymentSummaryRow: {
      backgroundColor: "transparent",
      borderRadius: radii.sm,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.xs,
      paddingVertical: spacing.xs,
    },
    paymentSummaryValue: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.tiny,
      fontVariant: ["tabular-nums"],
    },
    restoredDraftHint: {
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
      lineHeight: typography.lineHeight.body,
      padding: spacing.sm,
    },
    scrollView: { flex: 1 },
    screen: { flex: 1 },
    submittingOverlay: {
      alignItems: "center",
      backgroundColor: palette.scrim,
      flex: 1,
      justifyContent: "center",
      padding: spacing.lg,
    },
    submittingDialog: {
      alignItems: "center",
      backgroundColor: palette.surfaceContainer,
      borderRadius: radii.lg,
      elevation: 6,
      gap: spacing.md,
      maxWidth: "100%",
      minWidth: 240,
      padding: spacing.xl,
    },
    submittingLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.body,
      textAlign: "center",
    },
    secondaryButton: {
      alignItems: "center",
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flex: 1,
      justifyContent: "center",
      minHeight: 44,
      paddingHorizontal: spacing.sm,
    },
    secondaryButtonDisabled: { opacity: 0.5 },
    secondaryButtonLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.small,
    },
    deliveryDateSelector: {
      alignItems: "center",
      backgroundColor: palette.surfaceContainer,
      borderColor: palette.border,
      borderRadius: radii.md,
      borderWidth: 1,
      flexDirection: "row",
      gap: spacing.sm,
      justifyContent: "space-between",
      minHeight: 56,
      paddingHorizontal: spacing.sm,
    },
    deliveryDateText: { flex: 1, gap: 2 },
    deliveryDateTitle: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.medium,
      fontSize: typography.size.body,
    },
    state: {
      alignItems: "center",
      flex: 1,
      gap: spacing.md,
      justifyContent: "center",
      padding: spacing.xl,
    },
    stateText: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.body,
      textAlign: "center",
    },
    submitButton: {
      alignItems: "center",
      backgroundColor: palette.primary,
      borderRadius: radii.md,
      justifyContent: "center",
      minHeight: 50,
      paddingHorizontal: spacing.md,
    },
    checkoutSubmitButton: { flex: wide ? 1 : 0 },
    orderCheckoutSubmitButton: {
      // Override the shared invoice action's `flex: 1`; otherwise React
      // Native retains its zero flex-basis and ignores the percentage width.
      flex: 0,
      width: wide ? "50%" : "100%",
    },
    holdActionButton: {
      alignItems: "center",
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radii.md,
      flex: 1,
      flexDirection: "row",
      gap: spacing.xs,
      justifyContent: "center",
      minHeight: 50,
      paddingHorizontal: spacing.md,
    },
    holdActionLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.body,
    },
    submitButtonDisabled: { opacity: 0.45 },
    submitButtonLabel: {
      color: palette.onPrimary,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.body,
    },
    subtitle: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
    },
    previewRefreshing: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.medium,
      fontSize: typography.size.tiny,
      marginBottom: spacing.sm,
      textAlign: "center",
    },
    summaryLabel: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
    },
    summaryDivider: {
      backgroundColor: palette.border,
      height: StyleSheet.hairlineWidth,
      marginVertical: spacing.xs,
    },
    summaryHeading: {
      alignItems: "baseline",
      flexDirection: "row",
      justifyContent: "space-between",
    },
    summaryItemCount: {
      color: palette.onSurfaceMuted,
      fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.small,
    },
    summaryItems: { gap: spacing.xs },
    summaryRow: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm, flexWrap: "wrap" },
    summaryValue: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.medium,
      fontSize: typography.size.small,
      flexShrink: 1,
      textAlign: "right",
      fontVariant: ["tabular-nums"],
    },
    title: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: 20,
    },
    totalLabel: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: typography.size.body,
    },
    totalRow: {
      borderTopColor: palette.border,
      borderTopWidth: 1,
      flexDirection: "row",
      justifyContent: "space-between",
      paddingTop: spacing.sm,
    },
    totalValue: {
      color: palette.onSurface,
      fontFamily: typography.fontFamily.semibold,
      fontSize: 20,
    },
  });
}
