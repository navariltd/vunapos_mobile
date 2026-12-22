import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";

import {
  ShiftForm,
  ShiftBalanceList,
  ShiftBalance,
} from "@/features/pos/components/ShiftForm";
import { useToast } from "@/components/feedback/ToastProvider";
import {
  OpenPosShiftResult,
  useOpenPosShift,
} from "@/features/pos/hooks/useOpenPosShift";
import { PosPaymentMode, PosSession } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

type PosSessionGateScreenProps = {
  currency?: string;
  onShiftOpened?: (result: OpenPosShiftResult) => Promise<void> | void;
  paymentModes?: PosPaymentMode[];
  posProfile?: string;
  preservedDraft?: boolean;
  showHeader?: boolean;
  session: PosSession | null;
};

function openingAmount(value: string) {
  const normalized = value.trim();
  if (!normalized) return 0;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

/**
 * Prevents financial work until ERPNext has confirmed an open POS session.
 * When opening is required, the cashier can start their assigned POS profile
 * here with the backend-configured payment modes and balances.
 */
export function PosSessionGateScreen({
  currency,
  onShiftOpened,
  paymentModes = [],
  posProfile,
  preservedDraft = false,
  showHeader = true,
  session,
}: PosSessionGateScreenProps) {
  const { palette } = useAppearance();
  const toast = useToast();
  const opening = useOpenPosShift();
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(paymentModes.map((mode) => [mode.mode_of_payment, "0"])),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [invalidMode, setInvalidMode] = useState<string>();
  useEffect(() => {
    if (validationError || opening.error) {
      const message =
        validationError || opening.error || "Unable to open POS shift.";
      toast.error(message, { title: "POS shift needs attention" });
    }
  }, [opening.error, toast, validationError]);
  if (!session) {
    return (
      <View style={[styles.centered, { backgroundColor: palette.background }]}>
        <ActivityIndicator color={palette.primary} />
        <Text style={[styles.message, { color: palette.onSurfaceMuted }]}>
          Checking POS session…
        </Text>
        {preservedDraft ? (
          <Text>Your unfinished sale is preserved.</Text>
        ) : null}
      </View>
    );
  }

  const closingFailed = session.status === "CLOSING_FAILED";
  const closingInProgress = session.status === "CLOSING";
  const openingRequired = session.status === "OPENING_REQUIRED";
  const canOpen =
    openingRequired &&
    Boolean(posProfile) &&
    paymentModes.length > 0 &&
    !opening.isOpening;

  async function submitOpening() {
    if (!posProfile || !paymentModes.length || opening.isOpening) return;

    const openingBalances = paymentModes.map((mode) => {
      const amount = openingAmount(amounts[mode.mode_of_payment] || "");
      return { amount, mode_of_payment: mode.mode_of_payment };
    });
    const invalid = openingBalances.find(({ amount }) => amount === null);
    if (invalid) {
      setInvalidMode(invalid.mode_of_payment);
      setValidationError(
        `Enter a valid opening balance for ${invalid.mode_of_payment}.`,
      );
      return;
    }

    opening.clearError();
    setValidationError(null);
    const result = await opening.open({
      openingBalances: openingBalances.map(({ amount, mode_of_payment }) => ({
        mode_of_payment,
        opening_amount: amount ?? 0,
      })),
      posProfile,
    });
    if (result) await onShiftOpened?.(result);
  }

  if (!openingRequired) {
    const title = closingFailed
      ? "POS closing needs attention"
      : closingInProgress
        ? "POS closing in progress"
        : "POS session unavailable";
    const message = closingFailed
      ? `Closing entry ${session.closing_entry || ""} needs a supervisor review before sales can resume.`
      : closingInProgress
        ? "ERPNext is consolidating this shift. Sales remain blocked until it completes."
        : "The POS session could not be verified. Refresh and try again.";
    return (
      <SessionMessage
        message={
          preservedDraft
            ? `${message} Your unfinished sale is preserved.`
            : message
        }
        title={title}
      />
    );
  }

  return (
    <ShiftForm
      title="Open your shift"
      showHeader={showHeader}
      cashier={session.cashier_full_name}
      profile={posProfile}
      action={opening.isOpening ? "Starting…" : "Start shift"}
      actionLabel="Start POS shift"
      disabled={!canOpen}
      onSubmit={() => void submitOpening()}
    >
      {preservedDraft ? (
        <Text style={[styles.message, { color: palette.onSurfaceMuted }]}>
          Your unfinished sale is preserved. Review it after opening the shift
          before submitting.
        </Text>
      ) : null}
      <Text style={[styles.cardTitle, { color: palette.onSurface }]}>
        Opening balances
      </Text>
      <ShiftBalanceList>
        {paymentModes.map((mode) => (
          <ShiftBalance
            key={mode.mode_of_payment}
            name={mode.mode_of_payment}
            error={invalidMode === mode.mode_of_payment ? "Enter a valid opening balance of zero or more." : undefined}
            onClearError={() => { if (invalidMode === mode.mode_of_payment) { setInvalidMode(undefined); setValidationError(null); } }}
            currency={currency}
            paymentType={mode.type}
            accessibilityLabel={`${mode.mode_of_payment} opening balance`}
            editable={!opening.isOpening}
            keyboardType="decimal-pad"
            onBlur={() => {
              if (!amounts[mode.mode_of_payment]?.trim()) {
                setAmounts((current) => ({
                  ...current,
                  [mode.mode_of_payment]: "0",
                }));
              }
            }}
            onChangeText={(value) =>
              setAmounts((current) => ({
                ...current,
                [mode.mode_of_payment]: value,
              }))
            }
            onFocus={() => {
              if (amounts[mode.mode_of_payment] === "0") {
                setAmounts((current) => ({
                  ...current,
                  [mode.mode_of_payment]: "",
                }));
              }
            }}
            placeholder="0"
            placeholderTextColor={palette.onSurfaceMuted}
            value={amounts[mode.mode_of_payment] ?? "0"}
          />
        ))}
      </ShiftBalanceList>
      {!paymentModes.length ? (
        <Text style={[styles.message, { color: palette.error }]}>
          No payment modes are configured for this POS Profile. Ask an
          administrator to configure them before opening a shift.
        </Text>
      ) : null}
      {validationError || opening.error ? (
        <Text style={[styles.message, { color: palette.error }]}>
          {validationError || opening.error}
        </Text>
      ) : null}
    </ShiftForm>
  );
}

function SessionMessage({
  message,
  title,
}: {
  message: string;
  title: string;
}) {
  const { palette } = useAppearance();
  return (
    <View style={[styles.centered, { backgroundColor: palette.background }]}>
      <View
        accessibilityRole="alert"
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.title, { color: palette.onSurface }]}>
          {title}
        </Text>
        <Text style={[styles.message, { color: palette.onSurfaceMuted }]}>
          {message}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.md,
    padding: spacing.lg,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  centered: {
    flex: 1,
    gap: spacing.md,
    justifyContent: "center",
    padding: spacing.lg,
  },
  message: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  title: { fontFamily: typography.fontFamily.semibold, fontSize: 22 },
});
