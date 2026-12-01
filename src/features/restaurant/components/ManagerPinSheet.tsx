import { useState } from "react";
import { Button, HelperText, Text, TextInput } from "react-native-paper";
import { PosCartBody } from "@/features/pos/components/PosCartLayout";

import { verifyManagerPin, type ManagerPinAction } from "@/features/restaurant/api/restaurantApi";
import { restaurantErrorMessage } from "@/features/restaurant/api/restaurantClient";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";

/** A manager approves a controlled action with their PIN; returns a one-time token. */
export function ManagerPinSheet({
  action,
  title = "Manager approval",
  description = "A manager enters their PIN to approve this.",
  onApproved,
  onClose,
  inline = false,
  approvalProfile,
}: {
  action: ManagerPinAction;
  title?: string;
  description?: string;
  onApproved: (token: string) => void | Promise<void>;
  inline?: boolean;
  approvalProfile?: string;
  onClose: () => void;
}) {
  const { connection, posProfile } = useRestaurant();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  async function verify() {
    if (!pin.trim() || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const result = await verifyManagerPin(connection, { pos_profile: approvalProfile ?? posProfile, pin: pin.trim(), action });
      setPin("");
      await onApproved(result.token);
    } catch (caught) {
      setError(restaurantErrorMessage(caught, "The PIN could not be verified."));
      setPin("");
    } finally {
      setVerifying(false);
    }
  }

  const actions = (
        <>
          <Button onPress={onClose}>Cancel</Button>
          <Button disabled={!pin.trim()} loading={verifying} mode="contained" onPress={() => void verify()}>
            Approve
          </Button>
        </>
  );
  const fields = <>
      <TextInput
        accessibilityLabel="Manager PIN"
        autoFocus
        keyboardType="number-pad"
        label="Manager PIN"
        mode="outlined"
        onChangeText={setPin}
        onSubmitEditing={() => void verify()}
        secureTextEntry
        value={pin}
      />
      {error ? <HelperText type="error">{error}</HelperText> : null}
  </>;
  return inline ? <PosCartBody>
    <Text variant="titleMedium">{title}</Text>
    <Text>{description}</Text>
    {fields}{actions}
  </PosCartBody> : <Sheet description={description} footer={actions} onClose={onClose} title={title} visible>{fields}</Sheet>;
}
