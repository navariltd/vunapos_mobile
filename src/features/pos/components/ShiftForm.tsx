import { useState, type ReactNode } from "react";
import {
  ScrollView,
  Pressable,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputProps,
} from "react-native";
import { shiftActionColors } from "@/theme/tokens";
import { ShiftProfilePicker } from "./ShiftProfilePicker";
import { BrandMark } from "@/components/brand/BrandMark";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useAppearance } from "@/theme/AppearanceProvider";

export function ShiftForm({
  title,
  profile,
  cashier,
  action,
  actionLabel,
  disabled,
  onSubmit,
  onDismiss,
  children,
}: {
  title: string;
  profile?: string;
  cashier?: string | null;
  action: string;
  actionLabel: string;
  disabled: boolean;
  onSubmit: () => void;
  onDismiss?: () => void;
  children: ReactNode;
}) {
  const { palette, appearance } = useAppearance();
  const { width } = useWindowDimensions();
  const [switching, setSwitching] = useState(false);
  const dark = appearance === "dark";
  return (
    <KeyboardAwareFormScroll
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        alignItems: "center",
        padding: width < 600 ? 12 : 32,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 672,
          padding: width < 600 ? 16 : 28,
          gap: 16,
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderWidth: 1,
          borderRadius: 12,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottomWidth: 1,
            borderColor: palette.border,
            paddingBottom: 12,
          }}
        >
          <BrandMark size="small" />
          <View style={{ flexShrink: 1 }}>
            {cashier ? (
              <Text style={{ color: palette.onSurface, fontWeight: "600" }}>
                {cashier}
              </Text>
            ) : null}
            <Text style={{ color: palette.onSurfaceMuted, textAlign: "right" }}>
              Cashier
            </Text>
          </View>
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text
            accessibilityRole="header"
            style={{
              fontSize: 24,
              fontWeight: "600",
              color: palette.onSurface,
            }}
          >
            {title}
          </Text>
          {onDismiss && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel closing POS shift"
              onPress={onDismiss}
              style={{
                minWidth: 44,
                minHeight: 44,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: palette.onSurface, fontSize: 24 }}>×</Text>
            </Pressable>
          )}
        </View>
        <ShiftProfilePicker profile={profile} readOnly={Boolean(onDismiss)} onPending={setSwitching} />
        {children}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          disabled={disabled || switching}
          onPress={onSubmit}
          style={{
            minHeight: 48,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            backgroundColor:
              shiftActionColors[dark ? "dark" : "light"].background,
            opacity: disabled || switching ? 0.5 : 1,
          }}
        >
          <Text
            style={{
              fontWeight: "600",
              color: shiftActionColors[dark ? "dark" : "light"].foreground,
            }}
          >
            {action}
          </Text>
        </Pressable>
      </View>
    </KeyboardAwareFormScroll>
  );
}

export function ShiftBalance({
  name,
  detail,
  currency,
  ...input
}: TextInputProps & { name: string; detail?: string; currency?: string }) {
  const { palette } = useAppearance();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 56,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: palette.border,
        backgroundColor: palette.surfaceContainer,
        padding: 8,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: palette.onSurface, fontWeight: "600" }}>
          {name}
        </Text>
        {detail && (
          <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>
            {detail}
          </Text>
        )}
      </View>
      <View
        style={{
          width: "46%",
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 8,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: palette.border,
          backgroundColor: palette.surface,
        }}
      >
        <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>
          {currency}
        </Text>
        <TextInput
          {...input}
          keyboardType="decimal-pad"
          placeholderTextColor={palette.onSurfaceMuted}
          style={{
            flex: 1,
            minHeight: 44,
            textAlign: "right",
            color: palette.onSurface,
          }}
        />
      </View>
    </View>
  );
}

export function ShiftBalanceList({ children }: { children: ReactNode }) {
  const { height } = useWindowDimensions();
  return (
    <ScrollView
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      style={{
        height: Math.max(144, Math.min(312, height * 0.38)),
        flexGrow: 0,
      }}
      contentContainerStyle={{ gap: 8 }}
    >
      {children}
    </ScrollView>
  );
}
