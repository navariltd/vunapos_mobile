import { useState, type ReactNode } from "react";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { Modal, View, useWindowDimensions } from "react-native";
import { IconButton, Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { PosFixedPageHeader } from "./PosFixedPageHeader";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

/** Focused checkout surface; callers retain their own exit and transaction guards. */
export function CheckoutWorkflowFrame({ reference, locked, onBack, footer, children, summary }: {
  reference: string; locked: boolean; onBack: () => void; footer: ReactNode; children: ReactNode; summary?: ReactNode;
}) {
  const palette = useSellingPalette();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 768;
  const wide = width >= 1000;
  const [footerHeight, setFooterHeight] = useState(80);
  const back = () => { if (!locked) onBack(); };
  return <Modal visible transparent={!compact} animationType="slide" onRequestClose={back}>
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: compact ? palette.surface : palette.scrim,
      paddingTop: compact ? insets.top : spacing.md, paddingBottom: compact ? insets.bottom : spacing.md }}>
      <View accessibilityViewIsModal style={{ width: "100%", maxWidth: compact ? undefined : 1100, height: compact ? "100%" : height - insets.top - insets.bottom - 32,
        backgroundColor: palette.surface, overflow: "hidden", borderRadius: compact ? 0 : radii.lg }}>
        <PosFixedPageHeader><View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          <IconButton icon="arrow-left" accessibilityLabel="Back to bill" disabled={locked} onPress={back} />
          <View style={{ flex: 1 }}><Text style={{ fontFamily: typography.fontFamily.semibold, color: palette.onSurface }}>Checkout</Text>
            <Text style={{ color: palette.onSurfaceMuted, fontSize: typography.size.tiny }}>{reference}</Text></View>
        </View></PosFixedPageHeader>
        <View style={{ flex: 1, minHeight: 0, flexDirection: wide ? "row" : "column" }}>
          <KeyboardAwareFormScroll bottomOffset={footerHeight + spacing.md} style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}>
            {children}{!wide && summary}
          </KeyboardAwareFormScroll>
          {wide && <View style={{ width: "36%", borderLeftWidth: 1, borderColor: palette.border }}>
            <KeyboardAwareFormScroll contentContainerStyle={{ padding: spacing.md }}>{summary}</KeyboardAwareFormScroll>
          </View>}
        </View>
        <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} onLayout={event => setFooterHeight(event.nativeEvent.layout.height)}
          style={{ padding: spacing.md, borderTopWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}>{footer}</KeyboardStickyView>
      </View>
    </View>
  </Modal>;
}
