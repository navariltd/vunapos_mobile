import { useState } from "react";
import { TextInput, View } from "react-native";
import { Button, Text } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { useCreatePosCustomer } from "../hooks/useCreatePosCustomer";
import { useSellingPalette } from "@/theme/useSellingPalette";

/** Uses the same permitted creation request as the selling customer selector. */
export function CustomerCreateSheet({ posProfile, onClose, onCreated }: {
  posProfile: string; onClose: () => void; onCreated: (customer: string) => void;
}) {
  const palette = useSellingPalette();
  const [name, setName] = useState("");
  const creation = useCreatePosCustomer();
  return <Sheet visible title="New customer" onClose={() => { if (!creation.isCreating) onClose(); }}
    footer={<Button mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary}
      loading={creation.isCreating} disabled={creation.isCreating || !name.trim()} onPress={async () => {
        const result = await creation.create(name, posProfile);
        if (result) onCreated(result.customer);
      }}>Save</Button>}>
    <View style={{ gap: 8 }}>
      <Text style={{ color: palette.onSurfaceMuted }}>Customer name</Text>
      <TextInput accessibilityLabel="Customer name" value={name} onChangeText={setName} editable={!creation.isCreating}
        style={{ minHeight: 48, borderWidth: 1, borderColor: palette.border, borderRadius: 8, padding: 12, color: palette.onSurface }} />
      {creation.error && <Text accessibilityRole="alert" style={{ color: palette.error }}>{creation.error}</Text>}
    </View>
  </Sheet>;
}
