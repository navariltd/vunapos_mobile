import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRef, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Text } from "react-native-paper";

import { Screen } from "@/components/layout/Screen";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing, typography, radii, type AppPalette } from "@/theme/tokens";
import { PosFixedPageHeader } from "./PosFixedPageHeader";

/** A focused picker surface; callers retain their own search and selection rules. */
export function SearchSelectionScreen({ visible, title, closeLabel, onClose, search, headerAction, children, scrollTestID }: {
  visible: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  search?: { value: string; onChange: (query: string) => void; label: string; placeholder?: string };
  headerAction?: ReactNode;
  children: ReactNode;
  scrollTestID?: string;
}) {
  const { palette } = useAppearance();
  const styles = createStyles(palette);
  const input = useRef<TextInput>(null);
  function close() {
    input.current?.blur();
    Keyboard.dismiss();
    onClose();
  }
  if (!visible) return null;
  return <Modal testID="search-selection-screen" visible animationType="slide" presentationStyle="fullScreen" onRequestClose={close}
    onShow={() => input.current?.focus()}>
    <Screen>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <View style={styles.fill} accessibilityViewIsModal onTouchStart={event => event.stopPropagation()}>
          <PosFixedPageHeader>
            <View style={styles.header}>
              <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={close} style={styles.iconButton}>
                <MaterialCommunityIcons name="arrow-left" size={24} color={palette.onSurface} />
              </Pressable>
              <Text accessibilityRole="header" style={styles.title}>{title}</Text>
              {headerAction}
            </View>
          </PosFixedPageHeader>
          {search && <View style={styles.searchRow}>
            <MaterialCommunityIcons name="magnify" size={20} color={palette.onSurfaceMuted} />
            <TextInput ref={input} accessibilityLabel={search.label} autoCapitalize="none" autoCorrect={false}
              autoComplete="off" value={search.value} onChangeText={search.onChange}
              placeholder={search.placeholder || search.label} placeholderTextColor={palette.onSurfaceMuted}
              returnKeyType="search" style={styles.searchInput} />
            {search.value ? <Pressable accessibilityLabel="Clear search" accessibilityRole="button"
              style={styles.iconButton} onPress={() => { search.onChange(""); input.current?.focus(); }}>
              <MaterialCommunityIcons name="close" size={20} color={palette.onSurfaceMuted} />
            </Pressable> : null}
          </View>}
          <ScrollView testID={scrollTestID} style={styles.fill} contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" nestedScrollEnabled>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  </Modal>;
}

export function SearchSelectionRow({ label, description, selected, onPress, accessibilityLabel }: {
  label: string; description?: string | null; selected?: boolean; onPress: () => void; accessibilityLabel?: string;
}) {
  const { palette } = useAppearance();
  const styles = createStyles(palette);
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || `Select ${label}`}
    accessibilityState={{ selected: Boolean(selected) }} onPress={onPress}
    style={[styles.option, selected && { backgroundColor: palette.navSelected }]}>
    <View style={styles.optionText}>
      <Text style={styles.optionLabel}>{label}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}
    </View>
    {selected && <MaterialCommunityIcons name="check" size={20} color={palette.primary} />}
  </Pressable>;
}

function createStyles(palette: AppPalette) {
  return StyleSheet.create({
    fill: { flex: 1, minHeight: 0 },
    header: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    iconButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
    title: { flex: 1, flexShrink: 1, color: palette.onSurface, fontFamily: typography.fontFamily.semibold, fontSize: typography.size.body },
    searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginHorizontal: spacing.md,
      marginBottom: spacing.sm, minHeight: 48, paddingLeft: spacing.md, borderWidth: 1,
      borderColor: palette.border, borderRadius: radii.md, backgroundColor: palette.surfaceContainer },
    searchInput: { flex: 1, minHeight: 48, color: palette.onSurface, fontFamily: typography.fontFamily.regular,
      fontSize: typography.size.body, paddingVertical: spacing.sm },
    content: { paddingHorizontal: spacing.md, paddingBottom: spacing.lg },
    option: { minHeight: 56, paddingVertical: spacing.md, paddingHorizontal: spacing.sm,
      flexDirection: "row", alignItems: "center", gap: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    optionText: { flex: 1, gap: spacing.xs },
    optionLabel: { color: palette.onSurface, fontFamily: typography.fontFamily.medium, fontSize: typography.size.body },
    description: { color: palette.onSurfaceMuted, fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
  });
}
