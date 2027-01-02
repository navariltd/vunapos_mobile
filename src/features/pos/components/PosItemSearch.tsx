import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { Ref } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";
import { ItemGroupSelector, type ItemGroupFilter } from "./ItemGroupSelector";

type PosItemSearchProps = {
  inputRef?: Ref<TextInput>;
  itemGroupFilter?: ItemGroupFilter;
  compact?: boolean;
  onChangeText: (value: string) => void;
  onScanBarcode?: () => void;
  scanLabel?: string;
  onSubmit?: () => void;
  placeholder?: string;
  scanDisabled?: boolean;
  value: string;
};

export function PosItemSearch({
  inputRef,
  itemGroupFilter,
  compact = false,
  onChangeText,
  onScanBarcode,
  scanLabel = "Scan barcode with camera",
  onSubmit,
  scanDisabled = false,
  placeholder = "Search by item name, code, or barcode",
  value,
}: PosItemSearchProps) {
  const palette = useSellingPalette();

  return (
    <View
      style={[
        styles.container,
        compact && styles.compactContainer,
        {
          backgroundColor: palette.background,
          borderBottomColor: palette.border,
        },
      ]}
    >
      <View
        style={[
          styles.inputContainer,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <MaterialCommunityIcons
          color={palette.onSurfaceMuted}
          name="magnify"
          size={20}
        />
        <TextInput
          ref={inputRef}
          accessibilityLabel="Search items"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          placeholder={placeholder}
          placeholderTextColor={palette.onSurfaceMuted}
          returnKeyType="search"
          style={[styles.input, { color: palette.onSurface }]}
          value={value}
        />
      </View>
      {itemGroupFilter && <ItemGroupSelector {...itemGroupFilter} />}
      {onScanBarcode && <Pressable
        accessibilityHint={
          scanDisabled ? "Reconnect to scan a barcode" : undefined
        }
        accessibilityLabel={scanLabel}
        disabled={scanDisabled}
        onPress={onScanBarcode}
        style={[
          styles.cameraButton,
          { backgroundColor: palette.surface, borderColor: palette.border },
          scanDisabled && styles.cameraButtonDisabled,
        ]}
      >
        <MaterialCommunityIcons
          color={palette.onSurface}
          name="camera-outline"
          size={20}
        />
      </Pressable>}
    </View>
  );
}

const styles = StyleSheet.create({
  cameraButton: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  cameraButtonDisabled: { opacity: 0.58 },
  container: {
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  input: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    height: "100%",
    paddingVertical: 0,
  },
  compactContainer: {
    paddingTop: 8,
    paddingBottom: 8,
  },
  inputContainer: {
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: spacing.xs,
    height: 44,
    paddingHorizontal: spacing.sm,
  },
});
