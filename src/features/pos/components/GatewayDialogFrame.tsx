import type { ReactNode } from "react";
import { Modal, Pressable, View, useWindowDimensions } from "react-native";
import { Text } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

/** Shared gateway sheet: payment state and actions stay with the checkout controller. */
export function GatewayDialogFrame({ visible, channel, locked, onClose, children }: {
  visible: boolean; channel: string; locked: boolean; onClose: () => void; children: ReactNode;
}) {
  const palette = useSellingPalette();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 600;
  const dismiss = () => { if (!locked) onClose(); };
  return <Modal transparent animationType="fade" visible={visible} onRequestClose={dismiss} statusBarTranslucent>
    <View style={{ flex: 1, justifyContent: compact ? "flex-end" : "center", alignItems: "center", backgroundColor: palette.scrim, paddingHorizontal: compact ? 0 : spacing.md }}>
      <View accessibilityViewIsModal style={{ width: "100%", maxWidth: 768, maxHeight: height - insets.top - spacing.sm,
        backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1,
        borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, borderBottomLeftRadius: compact ? 0 : radii.lg,
        borderBottomRightRadius: compact ? 0 : radii.lg, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: compact ? spacing.md : spacing.xl, paddingVertical: compact ? spacing.md : spacing.lg, gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: palette.border }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: palette.onSurface, fontSize: typography.size.body, fontFamily: typography.fontFamily.semibold }}>M-PESA payment</Text>
            <Text style={{ color: palette.onSurfaceMuted, fontSize: typography.size.small }}>{channel}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close gateway payment" accessibilityState={{ disabled: locked }} disabled={locked} onPress={dismiss}
            style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", opacity: locked ? 0.4 : 1 }}>
            <MaterialCommunityIcons name="close" size={22} color={palette.onSurface} />
          </Pressable>
        </View>
        <KeyboardAwareFormScroll style={{ flexGrow: 0 }} contentContainerStyle={{ padding: compact ? spacing.md : spacing.xl, paddingBottom: Math.max(compact ? spacing.md : spacing.xl, insets.bottom), gap: compact ? spacing.lg : spacing.xl }}>
          {children}
        </KeyboardAwareFormScroll>
      </View>
    </View>
  </Modal>;
}
