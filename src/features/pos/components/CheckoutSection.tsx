import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { spacing, typography } from "@/theme/tokens";

export function CheckoutSection({ title, subtitle, alwaysOpen = false, forceOpen = false, children }: {
  title: string; subtitle?: string; alwaysOpen?: boolean; forceOpen?: boolean; children: ReactNode;
}) {
  const palette = useSellingPalette();
  const [open, setOpen] = useState(false);
  const expanded = alwaysOpen || forceOpen || open;
  return <View style={{ borderBottomColor: palette.border, borderBottomWidth: StyleSheet.hairlineWidth }}>
    <Pressable accessibilityRole="button" accessibilityLabel={title}
      accessibilityState={{ expanded }} disabled={alwaysOpen}
      onPress={() => setOpen(!open)}
      style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48, paddingVertical: spacing.sm }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: palette.onSurface, fontFamily: typography.fontFamily.semibold, fontSize: typography.size.small }}>{title}</Text>
        {subtitle ? <Text style={{ color: palette.onSurfaceMuted, fontSize: typography.size.tiny }}>{subtitle}</Text> : null}
      </View>
      {!alwaysOpen && <MaterialCommunityIcons name={expanded ? "chevron-up" : "chevron-down"} size={20} color={palette.onSurfaceMuted} />}
    </Pressable>
    <View accessibilityElementsHidden={!expanded} importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
      style={{ display: expanded ? "flex" : "none", gap: spacing.sm, paddingBottom: spacing.sm }}>
      {children}
    </View>
  </View>;
}
