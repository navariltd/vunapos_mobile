import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { PropsWithChildren, ReactNode, Ref } from "react";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { PosFixedPageHeader } from "./PosFixedPageHeader";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing, radii, typography } from "@/theme/tokens";

export function PosCartHeader({ subtitle, onBack, action }: { subtitle: string; onBack: () => void; action?: ReactNode }) {
  const { palette } = useAppearance();
  return (
    <PosFixedPageHeader>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back to items" accessibilityRole="button" onPress={onBack} style={[styles.back, { borderColor: palette.border }]}>
          <MaterialCommunityIcons color={palette.onSurface} name="arrow-left" size={22} />
        </Pressable>
        <View style={styles.heading}>
          <Text style={[styles.title, { color: palette.onSurface }]}>Cart</Text>
          <Text style={[styles.subtitle, { color: palette.onSurfaceMuted }]}>{subtitle}</Text>
        </View>
        {action}
      </View>
    </PosFixedPageHeader>
  );
}

export function PosCartBody({ children, stickyHeader = false, scrollRef }: PropsWithChildren<{ stickyHeader?: boolean; scrollRef?: Ref<KeyboardAwareScrollViewRef> }>) {
  const { height } = useWindowDimensions();
  return <KeyboardAwareFormScroll ref={scrollRef} testID="cart-body-scroll" stickyHeaderIndices={stickyHeader && height >= 800 ? [0] : undefined} style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>{children}</KeyboardAwareFormScroll>;
}

export function PosCartFooter({ children }: PropsWithChildren) {
  const { palette } = useAppearance();
  return <View testID="cart-footer" style={[styles.footer, { backgroundColor: palette.surface, borderTopColor: palette.border }]}>{children}</View>;
}

const styles = StyleSheet.create({
  header: { alignItems: "center", flexDirection: "row", gap: spacing.sm },
  back: { alignItems: "center", borderRadius: radii.pill, borderWidth: 1, height: 40, justifyContent: "center", width: 40 },
  heading: { flex: 1, gap: 2 },
  title: { fontFamily: typography.fontFamily.semibold, fontSize: 20 },
  subtitle: { fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
  scroll: { flex: 1 },
  content: { flexGrow: 1, gap: spacing.sm, padding: spacing.sm, paddingBottom: spacing.md },
  footer: { borderTopWidth: 1, maxHeight: "52%", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
});
