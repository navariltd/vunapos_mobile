import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "react-native-paper";

import { ShiftOverview } from "../components/ShiftOverview";
import { useToast } from "@/components/feedback/ToastProvider";
import {
  ShiftForm,
  ShiftBalanceList,
  ShiftClosingTotals,
  ShiftBalance,
} from "@/features/pos/components/ShiftForm";
import { ShiftCashDrops } from "@/features/pos/components/ShiftCashDrops";
import { ShiftDialogSurface } from "@/features/pos/components/ShiftDialogSurface";
import { formatPosCurrency } from "@/features/pos/currency";
import { useClosePosShift } from "@/features/pos/hooks/useClosePosShift";
import { usePosClosingPreview } from "@/features/pos/hooks/usePosClosingPreview";
import { PosSession } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

type PosCloseShiftScreenProps = {
  onReviewInvoice?: (name: string) => void;
  status?: PosSession["status"];
  currency?: string;
  currencyPrecision?: number;
  /** Retained for call-site compatibility; Home navigation is used instead. */
  onBackToPos?: () => void;
  onShiftClosed?: (session: PosSession) => void;
  posProfile?: string;
};


/**
 * Entry point for the server-authoritative POS closing workflow. The preview
 * and reconciliation stages are added here incrementally.
 */
export function PosCloseShiftScreen({
  onReviewInvoice,
  status,
  currency = "KES",
  currencyPrecision = 2,
  onShiftClosed,
  posProfile,
}: PosCloseShiftScreenProps) {
  const { palette } = useAppearance();
  const toast = useToast();
  const preview = usePosClosingPreview(posProfile);
  const closeShift = useClosePosShift();
  const [countedAmounts, setCountedAmounts] = useState<Record<string, string>>(
    {},
  );
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [invalidMode, setInvalidMode] = useState<string>();
  useEffect(() => {
    const message = validationError || preview.error || closeShift.error;
    if (message) {
      toast.error(message, {
        dedupeKey: `close-shift-error:${message}`,
        title: "Close shift needs attention",
      });
    }
  }, [closeShift.error, preview.error, toast, validationError]);

  if (!posProfile) {
    return (
      <View
        accessibilityRole="progressbar"
        style={[styles.state, { backgroundColor: palette.background }]}
      >
        <ActivityIndicator color={palette.primary} />
        <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
          Loading POS profile for shift closing…
        </Text>
      </View>
    );
  }

  function countedAmount(modeOfPayment: string, expectedAmount: number) {
    return countedAmounts[modeOfPayment] ?? formatAmountInput(expectedAmount);
  }

  async function reviewCounts() {
    if (!preview.data || preview.data.can_close === false) return;

    for (const payment of preview.data.payments) {
      const rawAmount = countedAmount(
        payment.mode_of_payment,
        payment.expected_amount,
      );
      if (!rawAmount.trim()) {
        setInvalidMode(payment.mode_of_payment);
        setValidationError(
          `Enter a counted amount for ${payment.mode_of_payment}.`,
        );
        return;
      }
      const amount = parseAmountInput(rawAmount);
      if (amount === null || amount < 0) {
        setInvalidMode(payment.mode_of_payment);
        setValidationError(
          `Enter a valid counted amount for ${payment.mode_of_payment}.`,
        );
        return;
      }
    }

    closeShift.clearError();
    setValidationError(null);
    await confirmClose();
  }

  async function confirmClose() {
    if (!preview.data || preview.data.can_close === false || !posProfile || closeShift.isClosing) return;
    const closingBalances = preview.data.payments.map((payment) => ({
      closing_amount:
        parseAmountInput(
          countedAmount(payment.mode_of_payment, payment.expected_amount),
        ) ?? 0,
      mode_of_payment: payment.mode_of_payment,
    }));
    const result = await closeShift.close({ closingBalances, posProfile });
    if (!result) return;
    setConfirmationVisible(false);
    onShiftClosed?.(result.session);
  }

  return (
    <>
      <View
        style={{ flex: 1, filter: confirmationVisible ? [{ blur: 4 }] : [] }}
      >
        <ShiftOverview profile={posProfile} preview={preview.data} currency={currency} precision={currencyPrecision} status={status}
          onReviewInvoice={onReviewInvoice}
          loading={preview.isLoading} error={preview.error || (!confirmationVisible ? validationError || closeShift.error : null)}
          disabled={closeShift.isClosing || preview.isLoading || !!preview.error} refresh={preview.reload}
          close={() => { setValidationError(null); setConfirmationVisible(true); }}
          cashOperations={preview.data && (preview.data.cash_drop_controls || !!preview.data.cash_drops?.length) ? <ShiftCashDrops
            preview={preview.data} currency={currency} precision={currencyPrecision} disabled={closeShift.isClosing}
            onBanked={preview.reload} onRecorded={(mode) => {
              setCountedAmounts(old => { const next = { ...old }; delete next[mode]; return next; });
              preview.reload();
            }}
          /> : null}
        />
      </View>
      {preview.data && confirmationVisible ? (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!closeShift.isClosing) setConfirmationVisible(false);
          }}
        >
          <ShiftDialogSurface>
            <ShiftForm
              title="Close your shift"
              cashier={preview.data.cashier_full_name}
              profile={posProfile}
              action={closeShift.isClosing ? "Closing…" : "Close shift"}
              actionLabel="Close POS Shift"
              disabled={closeShift.isClosing || preview.data?.can_close === false}
              onSubmit={() => void reviewCounts()}
              onDismiss={() => {
                if (!closeShift.isClosing) setConfirmationVisible(false);
              }}
            >
              <Text style={{ color: palette.onSurface }}>Closing balances</Text>
              <ShiftBalanceList>
                {preview.data.payments.map((p) => {
                  const raw = countedAmount(
                    p.mode_of_payment,
                    p.expected_amount,
                  );
                  const count = parseAmountInput(raw);
                  const money = (v: number) =>
                    formatPosCurrency(v, currency, currencyPrecision);
                  return (
                    <ShiftBalance
                      key={p.mode_of_payment}
                      name={p.mode_of_payment}
                      error={invalidMode === p.mode_of_payment ? "Enter a valid counted amount of zero or more." : undefined}
                      onClearError={() => { if (invalidMode === p.mode_of_payment) { setInvalidMode(undefined); setValidationError(null); } }}
                      currency={currency}
                      detail={`Expected ${money(p.expected_amount)} · ${count === null ? "Awaiting count" : count === p.expected_amount ? "Matched" : money(Math.abs(count - p.expected_amount)) + (count < p.expected_amount ? " short" : " over")}`}
                      value={raw}
                      accessibilityLabel={`Counted amount ${p.mode_of_payment}`}
                      editable={!closeShift.isClosing}
                      onChangeText={(value) =>
                        setCountedAmounts((current) => ({
                          ...current,
                          [p.mode_of_payment]: formatAmountInput(value),
                        }))
                      }
                    />
                  );
                })}
              </ShiftBalanceList>
              <ShiftClosingTotals payments={preview.data.payments}
                counted={(name, expected) => parseAmountInput(countedAmount(name, expected))}
                money={value => formatPosCurrency(value, currency, currencyPrecision)} />
              {!preview.data.payments.length && (
                <Text>No payment modes need closing reconciliation.</Text>
              )}
              {(validationError || closeShift.error) && (
                <StateCard
                  message={validationError || closeShift.error || ""}
                  palette={palette}
                  tone="error"
                />
              )}
            </ShiftForm>
          </ShiftDialogSurface>
        </Modal>
      ) : null}
    </>
  );
}

function StateCard({
  children,
  message,
  palette,
  tone,
}: {
  children?: React.ReactNode;
  message: string;
  palette: ReturnType<typeof useAppearance>["palette"];
  tone: "error";
}) {
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.stateCard,
        {
          backgroundColor:
            tone === "error" ? palette.errorSurface : palette.surface,
          borderColor: tone === "error" ? palette.error : palette.border,
        },
      ]}
    >
      <Text style={[styles.stateText, { color: palette.onError }]}>
        {message}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  stateCard: { borderRadius: radii.md, borderWidth: 1, gap: spacing.xs, padding: spacing.md },
  state: { alignItems: "center", flex: 1, gap: spacing.sm, justifyContent: "center", padding: spacing.lg },
  stateText: { fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
});

function parseAmountInput(value: string) {
  const normalized = value.replace(/,/g, "").trim();
  if (!/^-?\d+(?:\.\d*)?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
}

function formatAmountInput(value: string | number) {
  const input = String(value).trim();
  const negative = input.startsWith("-");
  const normalized = input.replace(/,/g, "").replace(/[^\d.]/g, "");
  if (!normalized) return negative ? "-" : "";

  const [integer, ...decimalParts] = normalized.split(".");
  const decimal = decimalParts.join("");
  const formattedInteger = integer
    ? Number(integer).toLocaleString(undefined, { maximumFractionDigits: 0 })
    : "0";

  const formatted = decimalParts.length
    ? `${formattedInteger}.${decimal}`
    : formattedInteger;
  return negative ? `-${formatted}` : formatted;
}
