import { router } from "expo-router";
import { useCallback, useState } from "react";
import { Modal, View } from "react-native";
import { Button, HelperText, Text } from "react-native-paper";

import { useToast } from "@/components/feedback/ToastProvider";
import {
  ShiftForm,
  ShiftBalance,
  ShiftBalanceList,
  ShiftClosingTotals,
} from "@/features/pos/components/ShiftForm";
import { ShiftCashDrops } from "@/features/pos/components/ShiftCashDrops";
import { ShiftDialogSurface } from "@/features/pos/components/ShiftDialogSurface";
import { ShiftOverview } from "@/features/pos/components/ShiftOverview";
import {
  closeShift,
  getClosingPreview,
} from "@/features/restaurant/api/restaurantApi";
import { restaurantErrorMessage } from "@/features/restaurant/api/restaurantClient";
import { RestaurantPlaceholder } from "@/features/restaurant/components/RestaurantPlaceholder";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { formatMoney } from "@/features/restaurant/format";
import { usePolledResource } from "@/features/restaurant/hooks/usePolledResource";
import { parseOpeningAmount } from "@/features/restaurant/logic/shift";
import { moreDestinations } from "@/features/restaurant/navigation";

/** Count the drawer per payment mode and close the user's own POS shift. */
export function RestaurantCloseShiftScreen() {
  const toast = useToast();
  const restaurant = useRestaurant();
  const fetcher = useCallback(
    () => getClosingPreview(restaurant.connection, restaurant.posProfile),
    [restaurant.connection, restaurant.posProfile],
  );
  const preview = usePolledResource(
    `closing:${restaurant.posProfile}`,
    fetcher,
    { intervalMs: 0 },
  );
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [showCounts, setShowCounts] = useState(false);
  const [closing, setClosing] = useState(false);
  const [invalidMode, setInvalidMode] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const money = (value: number) =>
    formatMoney(value, restaurant.currency, restaurant.currencyPrecision);

  if (!restaurant.needsShift) {
    return (
      <RestaurantPlaceholder
        icon="cash-register"
        title="No shift to close"
        description="Kitchen staff work without a POS shift."
      />
    );
  }
  if (!preview.data) {
    return preview.error ? (
      <RestaurantPlaceholder
        description={preview.error}
        icon="alert-circle-outline"
        title="Closing summary unavailable"
      >
        <Button mode="contained" onPress={() => void preview.refresh()}>
          Try again
        </Button>
      </RestaurantPlaceholder>
    ) : (
      <RestaurantPlaceholder icon="cash-register" title="Loading your shift" />
    );
  }
  const data = preview.data;

  function balances() {
    const rows = [];
    for (const payment of data.payments) {
      const raw = counted[payment.mode_of_payment];
      const amount =
        raw === undefined || raw === ""
          ? payment.expected_amount
          : parseOpeningAmount(raw);
      if (amount === null) return { invalid: payment.mode_of_payment };
      rows.push({
        mode_of_payment: payment.mode_of_payment,
        closing_amount: amount,
      });
    }
    return { rows };
  }

  async function close() {
    if (closing || data.can_close === false) return;
    const result = balances();
    if ("invalid" in result) {
      setInvalidMode(result.invalid);
      setError(`Enter a valid counted amount for ${result.invalid}.`);
      return;
    }
    setClosing(true);
    setError(null);
    try {
      const closed = await closeShift(restaurant.connection, {
        pos_profile: restaurant.posProfile,
        closing_balances: result.rows,
      });
      toast.success(`Shift closed (${closed.name}).`);
      // The refreshed bootstrap no longer has an open shift, so the gate returns.
      await restaurant.reload();
      router.navigate("/(restaurant)/more");
    } catch (caught) {
      setError(restaurantErrorMessage(caught, "Could not close your shift."));
    } finally {
      setClosing(false);
    }
  }

  return (
    <>
      <View style={{ flex: 1, filter: showCounts ? [{ blur: 4 }] : [] }}>
        <ShiftOverview profile={restaurant.posProfile} preview={data} currency={restaurant.currency} precision={restaurant.currencyPrecision} status={restaurant.shift?.status}
          onReviewInvoice={moreDestinations(restaurant).sales ? name => router.push({ pathname: "/(restaurant)/more/[page]", params: { page: "invoice", name, doctype: "Sales Invoice" } }) : undefined}
          loading={preview.isLoading} error={preview.error || error}
          disabled={closing || preview.isLoading || !!preview.error} refresh={() => void preview.refresh()} close={() => setShowCounts(true)}
          cashOperations={data.cash_drop_controls || !!data.cash_drops?.length ? <ShiftCashDrops
            preview={data} currency={restaurant.currency} precision={restaurant.currencyPrecision}
            disabled={closing || preview.isLoading || !!preview.error} onBanked={preview.refresh}
            onRecorded={(mode) => { setCounted(old => { const next = { ...old }; delete next[mode]; return next; }); void preview.refresh(); }}
          /> : null}
        />
      </View>
      {showCounts && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!closing) setShowCounts(false);
          }}
        >
          <ShiftDialogSurface>
            <ShiftForm
              profile={restaurant.posProfile}
              cashier={data.cashier_full_name}
              title="Close your shift"
              action="Close shift"
              actionLabel="Confirm close shift"
              disabled={closing || preview.isLoading || !!preview.error || data.can_close === false}
              onSubmit={() => void close()}
              onDismiss={() => {
                if (!closing) setShowCounts(false);
              }}
            >
              <Text>Closing balances</Text>
              <ShiftBalanceList>
                {data.payments.map((payment) => {
                  const raw = counted[payment.mode_of_payment];
                  const amount =
                    raw === undefined || raw === ""
                      ? payment.expected_amount
                      : (parseOpeningAmount(raw) ?? 0);
                  const difference = amount - payment.expected_amount;
                  return (
                    <ShiftBalance
                      key={payment.mode_of_payment}
                      name={payment.mode_of_payment}
                      error={invalidMode === payment.mode_of_payment ? "Enter a valid counted amount of zero or more." : undefined}
                      onClearError={() => { if (invalidMode === payment.mode_of_payment) { setInvalidMode(undefined); setError(null); } }}
                      currency={restaurant.currency}
                      detail={`Opening ${money(payment.opening_amount)} · Expected ${money(payment.expected_amount)} · ${Math.abs(difference) > 0.0001 ? money(Math.abs(difference)) + (difference > 0 ? " over" : " short") : "Matched"}`}
                      accessibilityLabel={`Counted amount ${payment.mode_of_payment}`}
                      editable={!closing}
                      value={raw ?? ""}
                      placeholder={String(payment.expected_amount)}
                      onChangeText={(value) =>
                        setCounted((current) => ({
                          ...current,
                          [payment.mode_of_payment]: value,
                        }))
                      }
                    />
                  );
                })}
              </ShiftBalanceList>
              <ShiftClosingTotals payments={data.payments} counted={(name, expected) =>
                counted[name] ? parseOpeningAmount(counted[name]) : expected
              } money={money} />
              {error ? <HelperText type="error">{error}</HelperText> : null}
            </ShiftForm>
          </ShiftDialogSurface>
        </Modal>
      )}
    </>
  );
}
