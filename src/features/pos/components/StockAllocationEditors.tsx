import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Text } from "react-native-paper";
import { useToast } from "@/components/feedback/ToastProvider";
import { usePosItemBatches } from "@/features/pos/hooks/usePosItemBatches";
import type { PosBatchAllocation, PosCartItem, PosSerialAllocation } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";

export function BatchAllocationEditor({
  disabled,
  ignoreStock = false,
  item,
  onSave,
  posProfile,
}: {
  disabled: boolean;
  ignoreStock?: boolean;
  item: Pick<PosCartItem, "item_code" | "item_name" | "qty" | "conversion_factor" | "batch_allocations">;
  onSave: (allocations: PosBatchAllocation[]) => void;
  posProfile?: string;
}) {
  const { palette } = useAppearance();
  const toast = useToast();
  const styles = createStyles(palette);
  const batches = usePosItemBatches({
    enabled: !disabled,
    itemCode: item.item_code,
    posProfile,
  });
  useEffect(() => {
    if (batches.error) {
      toast.error(batches.error, {
        title: "Could not load batches",
        dedupeKey: `batch-error:${item.item_code}:${batches.error}`,
      });
    }
  }, [batches.error, item.item_code, toast]);
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (item.batch_allocations || []).map((allocation) => [
        allocation.batch_no,
        String(allocation.qty),
      ]),
    ),
  );
  const requiredQty = item.qty * Number(item.conversion_factor || 1);
  const rows = (batches.data?.batches || []).map((batch) => ({
    ...batch,
    qty: Number(amounts[batch.batch_no] || 0),
  }));
  const allocatedQty = rows.reduce(
    (total, row) => total + (Number.isFinite(row.qty) ? row.qty : 0),
    0,
  );
  const remainingQty = requiredQty - allocatedQty;
  const hasInvalidQuantity = rows.some(
    (row) =>
      !Number.isFinite(row.qty) ||
      row.qty < 0 ||
      (!ignoreStock && row.qty > Number(row.available_qty || 0)),
  );
  const isComplete =
    !hasInvalidQuantity &&
    Math.abs(remainingQty) < 0.000001 &&
    allocatedQty > 0;

  function autoAllocate() {
    let remaining = requiredQty;
    const next: Record<string, string> = {};
    for (const batch of batches.data?.batches || []) {
      const quantity = Math.min(remaining, Number(batch.available_qty || 0));
      if (quantity > 0) next[batch.batch_no] = String(quantity);
      remaining -= quantity;
    }
    setAmounts(next);
  }

  function save() {
    onSave(
      rows
        .filter((row) => row.qty > 0)
        .map(({ available_qty, batch_no, expiry_date, qty }) => ({
          available_qty,
          batch_no,
          expiry_date,
          qty,
        })),
    );
  }

  return (
    <View style={styles.batchEditor}>
      <View style={styles.batchEditorHeader}>
        <View style={styles.batchHeading}>
          <Text style={styles.batchEditorTitle}>Batch allocation</Text>
          <Text style={styles.batchEditorMeta}>
            Select quantities from the currently available batches.
          </Text>
        </View>
        <Pressable
          accessibilityLabel={`Refresh batches for ${item.item_name}`}
          disabled={disabled}
          onPress={batches.reload}
          style={[
            styles.batchRefreshButton,
            disabled && styles.controlDisabled,
          ]}
        >
          <MaterialCommunityIcons
            color={palette.onSurface}
            name="refresh"
            size={18}
          />
        </Pressable>
      </View>
      {batches.isLoading ? (
        <Text style={styles.batchLoading}>Loading batch availability…</Text>
      ) : null}
      {batches.error ? (
        <Text style={styles.batchError}>{batches.error}</Text>
      ) : null}
      {batches.data ? (
        <>
          <View style={styles.batchSummary}>
            <View>
              <Text style={styles.batchSummaryLabel}>Required</Text>
              <Text style={styles.batchSummaryValue}>{requiredQty}</Text>
            </View>
            <View>
              <Text style={styles.batchSummaryLabel}>Allocated</Text>
              <Text style={styles.batchSummaryValue}>{allocatedQty}</Text>
            </View>
            <View>
              <Text style={styles.batchSummaryLabel}>Remaining</Text>
              <Text
                style={[
                  styles.batchSummaryValue,
                  remainingQty < 0 && styles.batchError,
                ]}
              >
                {remainingQty}
              </Text>
            </View>
          </View>
          {batches.data.batches.map((batch) => (
            <View key={batch.batch_no} style={styles.batchRow}>
              <View style={styles.batchRowContent}>
                <Text style={styles.batchName}>{batch.batch_no}</Text>
                <Text style={styles.batchMeta}>
                  Available {batch.available_qty || 0}
                  {batch.expiry_date
                    ? ` · Expires ${batch.expiry_date}`
                    : " · No expiry"}
                </Text>
              </View>
              <TextInput
                accessibilityLabel={`Allocation for batch ${batch.batch_no}`}
                editable={!disabled}
                inputMode="decimal"
                keyboardType="decimal-pad"
                onChangeText={(value) =>
                  setAmounts((current) => ({
                    ...current,
                    [batch.batch_no]: value,
                  }))
                }
                style={styles.batchInput}
                value={amounts[batch.batch_no] || ""}
              />
            </View>
          ))}
          {!batches.data.batches.length ? (
            <Text style={styles.batchLoading}>
              No valid batches currently have stock.
            </Text>
          ) : null}
          {hasInvalidQuantity ? (
            <Text style={styles.batchError}>
              An allocation cannot exceed the batch availability.
            </Text>
          ) : null}
          <View style={styles.batchActions}>
            <Pressable
              accessibilityLabel={`Auto allocate batches for ${item.item_name}`}
              disabled={disabled || !batches.data.batches.length}
              onPress={autoAllocate}
              style={[
                styles.batchSecondaryButton,
                (disabled || !batches.data.batches.length) &&
                  styles.controlDisabled,
              ]}
            >
              <Text style={styles.batchSecondaryLabel}>Auto allocate</Text>
            </Pressable>
            <Pressable
              accessibilityLabel={`Use automatic batch allocation for ${item.item_name}`}
              disabled={disabled}
              onPress={() => onSave([])}
              style={[
                styles.batchSecondaryButton,
                disabled && styles.controlDisabled,
              ]}
            >
              <Text style={styles.batchSecondaryLabel}>Use automatic</Text>
            </Pressable>
            <Pressable
              accessibilityLabel={`Save batch allocation for ${item.item_name}`}
              disabled={disabled || !isComplete}
              onPress={save}
              style={[
                styles.batchSaveButton,
                (disabled || !isComplete) && styles.controlDisabled,
              ]}
            >
              <Text style={styles.batchSaveLabel}>Save allocation</Text>
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );
}

export function SerialAllocationEditor({
  disabled,
  item,
  onSave,
  posProfile,
}: {
  disabled: boolean;
  item: Pick<PosCartItem, "item_code" | "item_name" | "qty" | "conversion_factor" | "serial_allocations">;
  onSave: (allocations: PosSerialAllocation[]) => void;
  posProfile?: string;
}) {
  const { palette } = useAppearance();
  const toast = useToast();
  const styles = createStyles(palette);
  const serialData = usePosItemBatches({
    enabled: !disabled,
    itemCode: item.item_code,
    posProfile,
  });
  useEffect(() => {
    if (serialData.error) {
      toast.error(serialData.error, {
        title: "Could not load serial numbers",
        dedupeKey: `serial-error:${item.item_code}:${serialData.error}`,
      });
    }
  }, [item.item_code, serialData.error, toast]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(
    () =>
      new Set(
        (item.serial_allocations || []).map(
          (allocation) => allocation.serial_no,
        ),
      ),
  );
  const required = item.qty * Number(item.conversion_factor || 1);
  const isWholeRequired = Number.isInteger(required) && required > 0;
  const serials = serialData.data?.serials || [];
  const filteredSerials = serials.filter((serial) =>
    serial.serial_no.toLowerCase().includes(query.trim().toLowerCase()),
  );

  function persist(next: Set<string>) {
    if (!isWholeRequired || next.size !== required) return;
    onSave(serials.filter((serial) => next.has(serial.serial_no)));
  }

  function toggle(serialNo: string) {
    const next = new Set(selected);
    if (next.has(serialNo)) next.delete(serialNo);
    else if (isWholeRequired && next.size < required) next.add(serialNo);
    setSelected(next);
    persist(next);
  }

  function addScannedSerial() {
    const matched = serials.find(
      (serial) => serial.serial_no.toLowerCase() === query.trim().toLowerCase(),
    );
    if (matched) {
      toggle(matched.serial_no);
      setQuery("");
    }
  }

  return (
    <View style={styles.serialEditor}>
      <Text style={styles.serialEditorTitle}>Serial numbers</Text>
      <View style={styles.serialSearchRow}>
        <TextInput
          accessibilityLabel={`Search serial numbers for ${item.item_name}`}
          editable={!disabled}
          onChangeText={setQuery}
          placeholder="Scan or search serial number"
          placeholderTextColor={palette.onSurfaceMuted}
          style={styles.serialSearchInput}
          value={query}
        />
        <Pressable
          accessibilityLabel={`Add scanned serial for ${item.item_name}`}
          disabled={disabled || !query.trim()}
          onPress={addScannedSerial}
          style={[
            styles.serialScanButton,
            (disabled || !query.trim()) && styles.controlDisabled,
          ]}
        >
          <Text style={styles.serialScanLabel}>Add</Text>
        </Pressable>
      </View>
      {serialData.isLoading ? (
        <Text style={styles.serialMeta}>Loading available serials…</Text>
      ) : null}
      {serialData.error ? (
        <Text style={styles.serialError}>{serialData.error}</Text>
      ) : null}
      {!isWholeRequired ? (
        <Text style={styles.serialError}>
          Serial-numbered items require a whole-number quantity.
        </Text>
      ) : null}
      {serialData.data ? (
        <>
          {filteredSerials.map((serial) => {
            const isSelected = selected.has(serial.serial_no);
            const isDisabled =
              disabled ||
              (!isSelected && (!isWholeRequired || selected.size >= required));
            return (
              <Pressable
                accessibilityLabel={`Select serial ${serial.serial_no}`}
                accessibilityRole="checkbox"
                accessibilityState={{
                  checked: isSelected,
                  disabled: isDisabled,
                }}
                disabled={isDisabled}
                key={serial.serial_no}
                onPress={() => toggle(serial.serial_no)}
                style={[
                  styles.serialRow,
                  isSelected && styles.serialRowSelected,
                  isDisabled && styles.controlDisabled,
                ]}
              >
                <MaterialCommunityIcons
                  color={
                    isSelected
                      ? palette.primary
                      : palette.onSurfaceMuted
                  }
                  name={
                    isSelected ? "checkbox-marked" : "checkbox-blank-outline"
                  }
                  size={21}
                />
                <View style={styles.serialRowContent}>
                  <Text style={styles.serialName}>{serial.serial_no}</Text>
                  {serial.batch_no ? (
                    <Text style={styles.serialMeta}>
                      Batch {serial.batch_no}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
          {!filteredSerials.length ? (
            <Text style={styles.serialMeta}>
              No matching serial numbers are available.
            </Text>
          ) : null}
          <View style={styles.serialSelectionStatus}>
            <Text
              style={[
                styles.serialSelectionCount,
                selected.size === required
                  ? styles.serialMeta
                  : styles.serialError,
              ]}
            >
              Selected {selected.size} / {required}
            </Text>
            <Text style={styles.serialMeta}>
              {selected.size === required
                ? "Saved automatically"
                : "Select the required serials"}
            </Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

function createStyles(palette: AppPalette) {
  return StyleSheet.create({
  batchActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  batchEditor: {
    borderTopColor: palette.border,
    borderTopWidth: 1,
    gap: spacing.sm,
    padding: spacing.sm,
  },
  batchEditorHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
  },
  batchEditorMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
    lineHeight: typography.lineHeight.body,
  },
  batchEditorTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  batchError: {
    color: palette.error,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  batchHeading: { flex: 1, gap: 2 },
  batchInput: {
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    color: palette.onSurface,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
    height: 36,
    includeFontPadding: false,
    minWidth: 68,
    paddingHorizontal: spacing.xs,
    paddingVertical: 0,
    textAlign: "center",
    textAlignVertical: "center",
  },
  batchLoading: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  batchMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  batchName: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  batchRefreshButton: {
    alignItems: "center",
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  batchRow: {
    alignItems: "center",
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    padding: spacing.sm,
  },
  batchRowContent: { flex: 1, gap: 2 },
  batchSaveButton: {
    alignItems: "center",
    backgroundColor: palette.primary,
    borderRadius: radii.sm,
    justifyContent: "center",
    minHeight: 36,
    paddingHorizontal: spacing.sm,
  },
  batchSaveLabel: {
    color: palette.onPrimary,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  batchSecondaryButton: {
    alignItems: "center",
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 36,
    paddingHorizontal: spacing.sm,
  },
  batchSecondaryLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  batchSummary: {
    backgroundColor: palette.surfaceContainer,
    borderRadius: radii.sm,
    flexDirection: "row",
    justifyContent: "space-between",
    padding: spacing.sm,
  },
  batchSummaryLabel: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  batchSummaryValue: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
    marginTop: 2,
  },
  controlDisabled: { opacity: 0.5 },
  serialEditor: {
    borderTopColor: palette.border,
    borderTopWidth: 1,
    gap: spacing.sm,
    padding: spacing.sm,
  },
  serialEditorTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  serialError: {
    color: palette.error,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  serialMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  serialName: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  serialRow: {
    alignItems: "center",
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.sm,
  },
  serialRowContent: { flex: 1, gap: 2 },
  serialRowSelected: { borderColor: palette.primary },
  serialScanButton: {
    alignItems: "center",
    backgroundColor: palette.primary,
    borderRadius: radii.sm,
    justifyContent: "center",
    minHeight: 38,
    paddingHorizontal: spacing.sm,
  },
  serialScanLabel: {
    color: palette.onPrimary,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  serialSearchInput: {
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    color: palette.onSurface,
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    height: 38,
    includeFontPadding: false,
    paddingHorizontal: spacing.sm,
    paddingVertical: 0,
    textAlignVertical: "center",
  },
  serialSearchRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.xs,
  },
  serialSelectionCount: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  serialSelectionStatus: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  });
}
