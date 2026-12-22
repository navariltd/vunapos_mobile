import { useState } from "react";
import { StyleSheet } from "react-native";
import { Button, HelperText, Text } from "react-native-paper";

import { useToast } from "@/components/feedback/ToastProvider";
import {
  ShiftForm,
  ShiftBalance,
  ShiftBalanceList,
} from "@/features/pos/components/ShiftForm";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { openShift } from "@/features/restaurant/api/restaurantApi";
import { restaurantErrorMessage } from "@/features/restaurant/api/restaurantClient";
import { RestaurantPlaceholder } from "@/features/restaurant/components/RestaurantPlaceholder";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import {
  openingBalances,
  shiftGateState,
} from "@/features/restaurant/logic/shift";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

/** Waiters, cashiers and managers open their own POS shift before they reach the floor. */
export function RestaurantShiftGate() {
  const { palette } = useAppearance();
  const toast = useToast();
  const { signOut } = useAppSession();
  const restaurant = useRestaurant();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [invalidMode, setInvalidMode] = useState<string>();
  const state = shiftGateState(restaurant.shift);
  const modes = restaurant.paymentModes.map((mode) => mode.mode_of_payment);

  const signOutButton = (
    <Button
      mode="text"
      onPress={() => void signOut()}
      textColor={palette.onSurfaceMuted}
    >
      Sign out
    </Button>
  );

  if (state.kind !== "open-required") {
    const copy =
      state.kind === "closing"
        ? [
            "Shift closing in progress",
            "ERPNext is consolidating your last shift. Try again when it completes.",
          ]
        : state.kind === "closing-failed"
          ? [
              "Shift closing needs attention",
              `Closing entry ${state.closingEntry ?? ""} needs a supervisor review first.`,
            ]
          : [
              "Shift unavailable",
              "Your POS shift could not be verified. Refresh and try again.",
            ];
    return (
      <RestaurantPlaceholder
        icon="cash-register"
        title={copy[0]}
        description={copy[1]}
      >
        <Button
          mode="contained"
          onPress={() => void restaurant.reload()}
          style={styles.retry}
        >
          Refresh
        </Button>
        {signOutButton}
      </RestaurantPlaceholder>
    );
  }

  async function open() {
    if (opening) return;
    const result = openingBalances(modes, amounts);
    if ("invalidMode" in result) {
      setInvalidMode(result.invalidMode);
      setError(`Enter a valid opening balance for ${result.invalidMode}.`);
      return;
    }
    setError(null);
    setOpening(true);
    try {
      await openShift(restaurant.connection, {
        pos_profile: restaurant.posProfile,
        opening_balance: result.balances,
      });
      toast.success("Shift opened.");
      // The refreshed bootstrap carries the open session and lifts the gate.
      await restaurant.reload();
    } catch (caught) {
      setError(restaurantErrorMessage(caught, "Could not open your shift."));
    } finally {
      setOpening(false);
    }
  }

  return (
    <ShiftForm
      title="Open your shift"
      profile={restaurant.posProfile}
      cashier={restaurant.shift?.cashier_full_name}
      action="Start shift"
      actionLabel="Start shift"
      disabled={opening || !modes.length}
      onSubmit={() => void open()}
    >
      <Text style={[styles.body, { color: palette.onSurfaceMuted }]}>
        Enter the cash and other balances you start with on{" "}
        {restaurant.posProfile}. Leave a field blank for zero.
      </Text>
      <ShiftBalanceList>
        {modes.length ? (
          modes.map((mode) => (
            <ShiftBalance
              name={mode}
              error={invalidMode === mode ? "Enter a valid opening balance of zero or more." : undefined}
              onClearError={() => { if (invalidMode === mode) { setInvalidMode(undefined); setError(null); } }}
              currency={restaurant.currency}
              accessibilityLabel={`${mode} opening balance`}
              editable={!opening}
              key={mode}
              keyboardType="decimal-pad"
              onChangeText={(value) =>
                setAmounts((current) => ({ ...current, [mode]: value }))
              }
              placeholder="0.00"
              value={amounts[mode] ?? ""}
            />
          ))
        ) : (
          <Text style={[styles.body, { color: palette.error }]}>
            This POS Profile has no payment modes. Ask an administrator to add
            them before opening a shift.
          </Text>
        )}
      </ShiftBalanceList>
      {error ? <HelperText type="error">{error}</HelperText> : null}
      {signOutButton}
    </ShiftForm>
  );
}

const styles = StyleSheet.create({
  body: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  content: { gap: spacing.md, padding: spacing.md },
  retry: { marginTop: spacing.sm },
  title: { fontFamily: typography.fontFamily.semibold, fontSize: 18 },
});
