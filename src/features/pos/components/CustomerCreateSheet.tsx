import { useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { Button, Text } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { useCreatePosCustomer } from "../hooks/useCreatePosCustomer";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { OutlinedInput } from "@/components/forms/OutlinedInput";

/** Uses the same permitted creation request as the selling customer selector. */
export function CustomerCreateSheet({ posProfile, onClose, onCreated }: {
  posProfile: string; onClose: () => void; onCreated: (customer: string) => void;
}) {
  const palette = useSellingPalette();
  const [name, setName] = useState("");
  const [attempted, setAttempted] = useState(false);
  const input = useRef<TextInput>(null);
  const fieldError = attempted && !name.trim() ? "Enter a customer name." : undefined;
  const creation = useCreatePosCustomer();
  return <Sheet visible title="New customer" onClose={() => { if (!creation.isCreating) onClose(); }}
    footer={<Button mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary}
      loading={creation.isCreating} disabled={creation.isCreating} onPress={async () => {
        setAttempted(true);
        if (!name.trim()) { input.current?.focus(); return; }
        const result = await creation.create(name, posProfile);
        if (result) onCreated(result.customer);
      }}>Save</Button>}>
    <View style={{ gap: 8 }}>
      <OutlinedInput label="Customer name" required error={fieldError} inputRef={input} palette={palette}
        value={name} onChangeText={setName} editable={!creation.isCreating} />
      {creation.error && <Text accessibilityRole="alert" style={{ color: palette.error }}>{creation.error}</Text>}
    </View>
  </Sheet>;
}
