import { MaterialCommunityIcons } from "@expo/vector-icons";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Text } from "react-native-paper";

import { useCreatePosCustomer } from "@/features/pos/hooks/useCreatePosCustomer";
import { usePosCustomerSearch } from "@/features/pos/hooks/usePosCustomerSearch";
import type { PosCustomerSearchResult, PosSaleCustomer } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";
import { SearchSelectionRow, SearchSelectionScreen } from "./SearchSelectionScreen";

type PosCustomerComboBoxProps = {
  borderLabel?: ReactNode;
  accessibilityLabel: string;
  allowCustomerCreation: boolean;
  disabled?: boolean;
  /** Retained for existing callers; search results now always use a full screen. */
  floatingOptions?: boolean;
  invalid?: boolean;
  showIcon?: boolean;
  onOpen?: () => void;
  onSelect: (customer: PosCustomerSearchResult) => void;
  optionAccessibilityPrefix?: string;
  placeholder?: string;
  posProfile?: string;
  selectedCustomer?: PosSaleCustomer | null;
};

export type PosCustomerComboBoxHandle = { dismiss: () => void };

/** Search permitted customers without changing the active sale until selection. */
export const PosCustomerComboBox = forwardRef<PosCustomerComboBoxHandle, PosCustomerComboBoxProps>(function PosCustomerComboBox({
  borderLabel = "Customer", accessibilityLabel, allowCustomerCreation, disabled = false,
  invalid = false, showIcon = false, onOpen, onSelect, optionAccessibilityPrefix = "Select customer",
  placeholder = "Search and select a customer", posProfile, selectedCustomer,
}, ref) {
  const { palette } = useAppearance();
  const styles = createStyles(palette);
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const creatingCustomer = showCreate && allowCustomerCreation;
  const [customerName, setCustomerName] = useState("");
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, [disabled, posProfile, allowCustomerCreation]);
  const search = usePosCustomerSearch(query, isOpen && !disabled && !creatingCustomer, posProfile);
  const creation = useCreatePosCustomer();
  function close() {
    generation.current++;
    setIsOpen(false);
    setShowCreate(false);
    setQuery("");
    Keyboard.dismiss();
  }
  useImperativeHandle(ref, () => ({ dismiss: close }));
  function open() {
    if (disabled) return;
    onOpen?.();
    generation.current++;
    setQuery("");
    setIsOpen(true);
  }
  function select(customer: PosCustomerSearchResult) {
    if (disabled) return;
    if (customer.customer !== selectedCustomer?.customer) onSelect(customer);
    close();
  }
  async function createCustomer() {
    const requestGeneration = generation.current;
    const customer = await creation.create(customerName, posProfile);
    // A completed creation must not alter a sale after the user cancels search.
    if (!customer || requestGeneration !== generation.current) return;
    setCustomerName("");
    select(customer);
  }
  return <View onTouchStart={event => event.stopPropagation()} style={styles.container}>
    {borderLabel && <View pointerEvents="none" style={styles.borderLabel}>
      {typeof borderLabel === "string" ? <Text style={styles.meta}>{borderLabel}</Text> : borderLabel}
    </View>}
    <Pressable testID="customer-combobox-input-row" accessibilityLabel={accessibilityLabel} accessibilityRole="button"
      accessibilityState={{ expanded: isOpen && !disabled, disabled }}
      accessibilityValue={{ text: selectedCustomer?.customerName || "" }}
      disabled={disabled} onPress={open} style={[styles.inputRow, invalid && styles.invalid, disabled && styles.disabled]}>
      {showIcon && <MaterialCommunityIcons name="account-outline" size={20} color={palette.onSurfaceMuted} />}
      <Text style={[styles.value, !selectedCustomer?.customerName && styles.placeholder]}>
        {selectedCustomer?.customerName || placeholder}
      </Text>
      <MaterialCommunityIcons name="chevron-down" size={20} color={palette.onSurfaceMuted} />
    </Pressable>
    <SearchSelectionScreen visible={isOpen && !disabled} title={creatingCustomer ? "New customer" : "Customer"}
      closeLabel={creatingCustomer ? "Back to customer search" : "Close customer options"}
      onClose={() => {
        if (creatingCustomer) { generation.current++; setShowCreate(false); }
        else close();
      }}
      scrollTestID="customer-combobox-results-scroll"
      search={creatingCustomer ? undefined : { value: query, onChange: setQuery,
        label: "Search customer names, phone or email", placeholder: "Name, phone or email" }}
      headerAction={!creatingCustomer && allowCustomerCreation ? <Pressable accessibilityRole="button" accessibilityLabel="Create customer"
        onPress={() => setShowCreate(true)} style={styles.createAction}>
        <MaterialCommunityIcons name="plus" size={20} color={palette.primary} />
        <Text style={styles.actionLabel}>New</Text>
      </Pressable> : undefined}>
      {creatingCustomer ? <View style={styles.createForm}>
        <TextInput accessibilityLabel="New customer name" autoFocus autoCapitalize="words" editable={!creation.isCreating}
          onChangeText={setCustomerName} placeholder="Customer name" placeholderTextColor={palette.onSurfaceMuted}
          style={styles.createInput} value={customerName} />
        {creation.error ? <Text accessibilityRole="alert" style={styles.error}>{creation.error}</Text> : null}
        <Pressable accessibilityLabel="Save customer" accessibilityRole="button"
          disabled={creation.isCreating || !customerName.trim()} onPress={() => void createCustomer()}
          style={[styles.saveButton, (creation.isCreating || !customerName.trim()) && styles.disabled]}>
          <Text style={styles.saveLabel}>{creation.isCreating ? "Creating…" : "Save customer"}</Text>
        </Pressable>
      </View> : <>
        {search.isLoading ? <Text style={styles.state}>Loading customers…</Text> : null}
        {search.error ? <View>
          <Text accessibilityRole="alert" style={styles.error}>{search.error}</Text>
          <Pressable accessibilityRole="button" onPress={() => void search.reload()} style={styles.createAction}>
            <Text style={styles.actionLabel}>Retry</Text>
          </Pressable>
        </View> : null}
        {!search.isLoading && !search.error && !search.rows.length ? <Text style={styles.state}>No customers found.</Text> : null}
        {search.rows.map(customer => <SearchSelectionRow key={customer.customer} label={customer.customerName}
          description={customer.mobile || customer.email || customer.customer}
          selected={customer.customer === selectedCustomer?.customer}
          accessibilityLabel={`${optionAccessibilityPrefix} ${customer.customerName}`} onPress={() => select(customer)} />)}
      </>}
    </SearchSelectionScreen>
  </View>;
});

function createStyles(palette: AppPalette) {
  return StyleSheet.create({
    container: { marginTop: spacing.sm },
    borderLabel: { position: "absolute", top: -8, left: 12, maxWidth: "90%", zIndex: 3, paddingHorizontal: 4, backgroundColor: palette.surfaceContainer },
    inputRow: { alignItems: "center", backgroundColor: palette.surfaceContainer, borderColor: palette.border,
      borderRadius: radii.md, borderWidth: 1, flexDirection: "row", gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    value: { flex: 1, color: palette.onSurface, fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
    placeholder: { color: palette.onSurfaceMuted },
    meta: { color: palette.onSurfaceMuted, fontFamily: typography.fontFamily.regular, fontSize: typography.size.tiny },
    disabled: { opacity: 0.5 },
    invalid: { borderColor: palette.error },
    createAction: { flexDirection: "row", alignItems: "center", gap: spacing.xs, minHeight: 48, paddingHorizontal: spacing.sm },
    actionLabel: { color: palette.primary, fontFamily: typography.fontFamily.semibold, fontSize: typography.size.small },
    state: { color: palette.onSurfaceMuted, fontFamily: typography.fontFamily.regular, fontSize: typography.size.body, paddingVertical: spacing.md },
    error: { color: palette.error, fontFamily: typography.fontFamily.regular, fontSize: typography.size.small, paddingVertical: spacing.sm },
    createForm: { paddingTop: spacing.sm, gap: spacing.md },
    createInput: { borderColor: palette.border, borderRadius: radii.md, borderWidth: 1, color: palette.onSurface,
      fontFamily: typography.fontFamily.regular, fontSize: typography.size.body, minHeight: 48, paddingHorizontal: spacing.md },
    saveButton: { alignItems: "center", backgroundColor: palette.primary, borderRadius: radii.md, justifyContent: "center", minHeight: 48 },
    saveLabel: { color: palette.onPrimary, fontFamily: typography.fontFamily.semibold, fontSize: typography.size.body },
  });
}
