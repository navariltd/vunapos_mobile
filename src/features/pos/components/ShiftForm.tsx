import { useEffect, useRef, useState, type ReactNode } from "react";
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
  showHeader = true,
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
  showHeader?: boolean;
  action: string;
  actionLabel: string;
  disabled: boolean;
  onSubmit: () => void;
  onDismiss?: () => void;
  children: ReactNode;
}) {
  const { palette, appearance } = useAppearance();
  const { width } = useWindowDimensions();
  const phone = width < 600;
  const [switching, setSwitching] = useState(false);
  const dark = appearance === "dark";
  return (
    <KeyboardAwareFormScroll
      mode={phone ? "insets" : "layout"}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: phone ? "flex-start" : "center",
        alignItems: "center",
        padding: phone ? 0 : 32,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 672,
          flexGrow: phone ? 1 : 0,
          padding: phone ? 16 : 28,
          gap: 16,
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderWidth: phone ? 0 : 1,
          borderRadius: phone ? 0 : 12,
        }}
      >
        {showHeader && <View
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
        </View>}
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
              flexShrink: 1,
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
        <View style={{ marginTop: phone ? "auto" : 0, gap: 8 }}>
        {onDismiss && (
          <Text style={{ textAlign: "center", fontSize: 12, color: palette.onSurfaceMuted }}>This ends your shift.</Text>
        )}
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
              fontWeight: "700",
              color: shiftActionColors[dark ? "dark" : "light"].foreground,
            }}
          >
            {action}
          </Text>
        </Pressable>
        </View>
      </View>
    </KeyboardAwareFormScroll>
  );
}

export function ShiftClosingTotals({ payments, counted, money }: {
  payments: readonly { mode_of_payment: string; expected_amount: number }[];
  counted: (name: string, expected: number) => number | null;
  money: (amount: number) => string;
}) {
  const { palette } = useAppearance();
  let total = 0, expected = 0, complete = true;
  for (const row of payments) {
    const amount = counted(row.mode_of_payment, row.expected_amount);
    if (amount === null || amount < 0) complete = false;
    else total += amount;
    expected += row.expected_amount;
  }
  return <View style={{ gap: 4, borderTopWidth: 1, borderColor: palette.border, paddingTop: 12 }}>
    {[
      ["Total counted", complete ? money(total) : "Awaiting count"],
      ["Difference", complete ? money(total - expected) : "—"],
    ].map(([label, value], i) => {
      const style = { color: palette.onSurface, fontWeight: i === 0 ? "600" as const : "400" as const };
      return <View key={label} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Text style={style}>{label}</Text>
        <Text style={[style, { textAlign: "right", flexShrink: 1, fontVariant: ["tabular-nums"] }]}>{value}</Text>
      </View>;
    })}
  </View>;
}

export function ShiftBalance({
  error,
  onClearError,
  name,
  paymentType,
  detail,
  currency,
  ...input
}: TextInputProps & { name: string; paymentType?: string | null; detail?: string; currency?: string; error?: string; onClearError?: () => void }) {
  const inputRef = useRef<TextInput>(null);
  useEffect(() => { if (error) inputRef.current?.focus(); }, [error]);
  const { palette, appearance } = useAppearance();
  const [focused, setFocused] = useState(false);
  const phone = useWindowDimensions().width < 600;
  const active = phone && focused && input.editable !== false;
  const accent = shiftActionColors[appearance === "dark" ? "dark" : "light"].focus;
  const hint = detail && (
    <Text style={{ color: palette.onSurfaceMuted, fontSize: 12, ...(phone && { marginStart: 8, marginTop: 4 }) }}>{detail}</Text>
  );
  return (
    <View
      style={phone ? undefined : {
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
      {phone ? (
        <Text pointerEvents="none" style={{ alignSelf: "flex-start", marginHorizontal: 8, paddingHorizontal: 4, marginBottom: -8, zIndex: 1, fontSize: 12, fontWeight: "700", color: active ? accent : palette.onSurfaceMuted, backgroundColor: palette.surface }}>
          {name}
        </Text>
      ) : <View style={{ flex: 1 }}>
        <Text style={{ color: palette.onSurface, fontWeight: "600" }}>
          {name}
        </Text>
        {paymentType && paymentType !== name && <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>{paymentType}</Text>}
        {hint}
      </View>}
      <View
        style={{
          width: phone ? "100%" : "46%",
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: active ? 7 : 8,
          paddingVertical: phone && !active ? 1 : 0,
          borderRadius: 8,
          borderWidth: active ? 2 : 1,
          borderColor: error ? palette.error : active ? accent : palette.border,
          backgroundColor: palette.surface,
        }}
      >
        <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>
          {currency}
        </Text>
        <TextInput
          {...input}
          ref={inputRef}
          accessibilityHint={error || input.accessibilityHint}
          onChangeText={value => { onClearError?.(); input.onChangeText?.(value); }}
          onFocus={event => { setFocused(true); input.onFocus?.(event); }}
          onBlur={event => { setFocused(false); input.onBlur?.(event); }}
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
      {phone && hint}
      {error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: palette.error, fontSize: 12, flexShrink: 1 }}>{error}</Text>}
    </View>
  );
}

export function ShiftBalanceList({ children }: { children: ReactNode }) {
  const { height, width } = useWindowDimensions();
  // The keyboard controller tracks inputs whose nearest scroll parent is
  // the keyboard-aware form. A nested list prevents it from revealing a row.
  if (width < 600) return <View style={{ gap: 8 }}>{children}</View>;
  const listHeight = Math.max(144, Math.min(312, height * 0.38));
  return (
    <ScrollView
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      style={{
        height: listHeight,
        flexGrow: 0,
      }}
      contentContainerStyle={{ gap: 8 }}
    >
      {children}
    </ScrollView>
  );
}
