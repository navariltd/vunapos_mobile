import { MaterialCommunityIcons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useEffect, useMemo, useRef, useState, type RefCallback } from "react";
import {
  Modal,
  Keyboard,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { Text } from "react-native-paper";

import { PosCheckoutFieldDefinition } from "@/features/pos/types";
import { useCheckoutLinkOptions } from "@/features/pos/hooks/useCheckoutLinkOptions";
import { SearchSelectionRow, SearchSelectionScreen } from "./SearchSelectionScreen";
import { PosCheckoutAttachmentField } from "./PosCheckoutAttachmentField";
import { useLinkOptionLoader, type LinkOptionLoader } from "@/features/pos/hooks/useLinkOptionLoader";
import { useAppearance } from "@/theme/AppearanceProvider";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";

export type PosCheckoutFieldValues = Record<string, string>;

type Props = {
  disabled?: boolean;
  fields?: PosCheckoutFieldDefinition[];
  invalidFieldname?: string;
  validationAttempted?: boolean;
  fieldRef?: (fieldname: string) => RefCallback<View>;
  onChange: (fieldname: string, value: string) => void;
  transactionDoctype: PosCheckoutFieldDefinition["doctype"];
  values: PosCheckoutFieldValues;
};

function dateFromInput(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

function dateInputValue(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(dateFromInput(value));
}

/** Native fields supplied by the server-approved POS checkout configuration. */
export function PosCheckoutFieldsCard({
  disabled,
  fields,
  invalidFieldname,
  validationAttempted,
  fieldRef,
  onChange,
  transactionDoctype,
  values,
}: Props) {
  const { palette } = useAppearance();
  const styles = createStyles(palette);
  const configuredFields = useMemo(
    () =>
      (fields ?? [])
        .filter((field) => field.doctype === transactionDoctype)
        .sort(
          (left, right) =>
            (left.order ?? 0) - (right.order ?? 0) ||
            left.label.localeCompare(right.label),
        ),
    [fields, transactionDoctype],
  );
  const [dateField, setDateField] = useState<PosCheckoutFieldDefinition>();
  const [selectField, setSelectField] = useState<PosCheckoutFieldDefinition>();
  const inputRefs = useRef<Record<string, TextInput | null>>({});

  useEffect(() => {
    if (!invalidFieldname) return;
    inputRefs.current[invalidFieldname]?.focus();
  }, [invalidFieldname]);

  if (!configuredFields.length) return null;

  const selectOptions = (selectField?.options ?? "")
    .split("\n")
    .map((option) => option.trim())
    .filter(Boolean);

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Additional details</Text>
      <Text style={styles.cardHint}>
        Complete the details configured for this {transactionDoctype}.
      </Text>
      {configuredFields.map((field) => {
        const value = values[field.fieldname] ?? "";
        const isCheck = field.fieldtype === "Check";
        const isDate = field.fieldtype === "Date";
        const isSelect = field.fieldtype === "Select";
        const isLongText = field.fieldtype === "Long Text";
        const isLink = field.fieldtype === "Link";
        const missing = isCheck ? value !== "1" && value !== "true" : !value.trim();
        const hasRequiredError = invalidFieldname === field.fieldname ||
          Boolean(validationAttempted && field.required && missing);

        return (
          <View
            key={`${field.doctype}-${field.fieldname}`}
            ref={fieldRef?.(field.fieldname)}
            collapsable={false}
            style={styles.field}
          >
            {isCheck ? (
              <>
                <View
                  style={[
                    styles.checkRow,
                    hasRequiredError && styles.invalidField,
                  ]}
                >
                  <View style={styles.checkText}>
                    <Text style={styles.fieldLabel}>
                      {field.label}
                      {field.required ? " *" : ""}
                    </Text>
                    {field.help_text ? (
                      <Text style={styles.fieldHelp}>{field.help_text}</Text>
                    ) : null}
                  </View>
                  <Switch
                    accessibilityLabel={`Enable ${field.label}`}
                    disabled={disabled}
                    onValueChange={(checked) =>
                      onChange(field.fieldname, checked ? "1" : "0")
                    }
                    thumbColor={palette.onSurface}
                    trackColor={{ false: palette.border, true: palette.success }}
                    value={value === "1" || value === "true"}
                  />
                </View>
                {hasRequiredError ? (
                  <Text accessibilityRole="alert" style={styles.errorText}>This field is required.</Text>
                ) : null}
              </>
            ) : (
              <>
                <Text style={styles.fieldLabel}>
                  {field.label}
                  {field.required ? " *" : ""}
                </Text>
                {isDate ? (
                  <Pressable
                    accessibilityLabel={`Choose ${field.label}`}
                    disabled={disabled}
                    onPress={() => setDateField(field)}
                    style={[
                      styles.selectButton,
                      disabled && styles.disabled,
                      hasRequiredError && styles.invalidField,
                    ]}
                  >
                    <MaterialCommunityIcons
                      color={palette.onSurfaceMuted}
                      name="calendar-month-outline"
                      size={20}
                    />
                    <Text style={styles.selectButtonLabel}>
                      {value
                        ? formatDate(value)
                        : field.placeholder || `Select ${field.label}`}
                    </Text>
                  </Pressable>
                ) : isSelect ? (
                  <Pressable
                    accessibilityLabel={`Choose ${field.label}`}
                    disabled={disabled}
                    onPress={() => setSelectField(field)}
                    style={[
                      styles.selectButton,
                      disabled && styles.disabled,
                      hasRequiredError && styles.invalidField,
                    ]}
                  >
                    <Text style={styles.selectButtonLabel}>
                      {value || field.placeholder || `Select ${field.label}`}
                    </Text>
                    <MaterialCommunityIcons
                      color={palette.onSurfaceMuted}
                      name="chevron-down"
                      size={20}
                    />
                  </Pressable>
                ) : field.fieldtype === "Attach" || field.fieldtype === "Attach Image" ? (
                  <PosCheckoutAttachmentField field={field} value={value} disabled={disabled} invalid={hasRequiredError}
                    onChange={nextValue=>onChange(field.fieldname,nextValue)}/>
                ) : isLink ? (
                  <PosCheckoutLinkComboBox
                    disabled={disabled}
                    field={field}
                    invalid={hasRequiredError}
                    onChange={onChange}
                    value={value}
                  />
                ) : (
                  <TextInput
                    accessibilityLabel={field.label}
                    editable={!disabled}
                    multiline={isLongText}
                    numberOfLines={isLongText ? 4 : 1}
                    onChangeText={(nextValue) =>
                      onChange(field.fieldname, nextValue)
                    }
                    placeholder={field.placeholder || `Enter ${field.label}`}
                    placeholderTextColor={palette.onSurfaceMuted}
                    style={[
                      styles.input,
                      isLongText && styles.longTextInput,
                      hasRequiredError && styles.invalidField,
                    ]}
                    ref={(input) => {
                      inputRefs.current[field.fieldname] = input;
                    }}
                    value={value}
                  />
                )}
                {field.help_text ? (
                  <Text style={styles.fieldHelp}>{field.help_text}</Text>
                ) : null}
                {hasRequiredError ? (
                  <Text accessibilityRole="alert" style={styles.errorText}>This field is required.</Text>
                ) : null}
              </>
            )}
          </View>
        );
      })}

      {dateField ? (
        <DateTimePicker
          mode="date"
          negativeButton={{ label: "Cancel" }}
          onDismiss={() => setDateField(undefined)}
          onValueChange={(_event, selectedDate) => {
            onChange(dateField.fieldname, dateInputValue(selectedDate));
            setDateField(undefined);
          }}
          positiveButton={{ label: "Select" }}
          value={dateFromInput(
            values[dateField.fieldname] || dateInputValue(new Date()),
          )}
        />
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => setSelectField(undefined)}
        transparent
        visible={Boolean(selectField)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityLabel="Dismiss checkout field options"
            onPress={() => setSelectField(undefined)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select {selectField?.label}</Text>
            {selectOptions.map((option) => (
              <Pressable
                key={option}
                onPress={() => {
                  if (selectField) onChange(selectField.fieldname, option);
                  setSelectField(undefined);
                }}
                style={styles.option}
              >
                <Text style={styles.optionLabel}>{option}</Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setSelectField(undefined)}
              style={styles.cancelButton}
            >
              <Text style={styles.cancelButtonLabel}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/**
 * Frappe Link fields are server-searchable rather than a fixed option list.
 * Present them as a native searchable combo box so they have the same clear
 * choose-from-a-popup interaction as Select fields without allowing arbitrary
 * values to be submitted.
 */
export function PosCheckoutLinkComboBox({
  loadOptions,
  filters,
  disabled,
  field,
  invalid,
  onChange,
  value,
}: {
  loadOptions?: LinkOptionLoader;
  disabled?: boolean;
  field: import("../hooks/useCheckoutLinkOptions").SearchField;
  filters?: string;
  invalid?: boolean;
  onChange: (fieldname: string, value: string) => void;
  value: string;
}) {
  const { palette } = useAppearance();
  const styles = createStyles(palette);
  const [isVisible, setIsVisible] = useState(false);
  const [query, setQuery] = useState("");
  const checkoutSearch = useCheckoutLinkOptions(
    isVisible && !disabled && !loadOptions && field.fieldtype !== "Select" ? field : undefined,
    query,
    filters,
  );
  const externalSearch = useLinkOptionLoader(loadOptions, query, isVisible && !disabled);
  const linkSearch = loadOptions ? externalSearch : checkoutSearch;

  function dismiss() {
    setIsVisible(false);
    setQuery("");
    Keyboard.dismiss();
  }
  const choices = field.fieldtype === "Select"
    ? (field.options || "").split("\n").filter(v => v && v.toLowerCase().includes(query.toLowerCase())).map(value => ({value,label:value}))
    : linkSearch.options;

  return (
    <>
      <Pressable
        accessibilityLabel={`Choose ${field.label}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: Boolean(disabled), expanded: isVisible && !disabled }}
        disabled={disabled}
        onPress={() => setIsVisible(true)}
        style={[
          styles.selectButton,
          disabled && styles.disabled,
          invalid && styles.invalidField,
        ]}
      >
        <Text style={styles.selectButtonLabel}>
          {value || field.placeholder || `Select ${field.label}`}
        </Text>
        <MaterialCommunityIcons
          color={palette.onSurfaceMuted}
          name="chevron-down"
          size={20}
        />
      </Pressable>

      <SearchSelectionScreen visible={isVisible && !disabled} title={`Select ${field.label}`}
        closeLabel={`Close ${field.label} options`} onClose={dismiss}
        search={{ value: query, onChange: setQuery, label: `Search ${field.label}`,
          placeholder: field.placeholder || `Search ${field.label}` }}
        headerAction={value ? <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${field.label}`}
          onPress={() => { onChange(field.fieldname, ""); dismiss(); }}
          style={styles.comboCloseButton}><Text style={styles.optionLabel}>Clear</Text></Pressable> : undefined}>
        {field.fieldtype !== "Select" && linkSearch.isLoading ? <Text style={styles.fieldHelp}>Searching…</Text>
          : field.fieldtype !== "Select" && linkSearch.error ? <View>
            <Text accessibilityRole="alert" style={styles.errorText}>{linkSearch.error}</Text>
            <Pressable accessibilityRole="button" onPress={linkSearch.retry} style={styles.option}>
              <Text style={styles.optionLabel}>Retry search</Text>
            </Pressable>
          </View> : choices.length ? choices.map(option => <SearchSelectionRow key={option.value}
            label={option.label} description={option.label !== option.value ? option.value : undefined}
            selected={option.value === value} onPress={() => { onChange(field.fieldname, option.value); dismiss(); }} />)
          : <Text style={styles.fieldHelp}>No matching records.</Text>}
      </SearchSelectionScreen>
    </>
  );
}

function createStyles(palette: AppPalette) {
  return StyleSheet.create({
  card: {
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  cardHint: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.compact,
  },
  cardTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  cancelButton: { alignItems: "center", padding: spacing.md },
  cancelButtonLabel: {
    color: palette.primary,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  checkRow: { alignItems: "center", flexDirection: "row", gap: spacing.md },
  checkText: { flex: 1, gap: spacing.xs },
  comboCloseButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", padding: spacing.xs },
  disabled: { opacity: 0.55 },
  errorText: {
    color: palette.error,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.compact,
  },
  field: { gap: spacing.xs, marginTop: spacing.sm },
  fieldHelp: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.compact,
  },
  fieldLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  invalidField: {
    borderColor: palette.error,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  input: {
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    color: palette.onSurface,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  longTextInput: {
    minHeight: 104,
    paddingTop: spacing.sm,
    textAlignVertical: "top",
  },
  modalBackdrop: {
    alignItems: "center",
    backgroundColor: palette.scrim,
    flex: 1,
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    maxHeight: "80%",
    padding: spacing.lg,
    width: "100%",
  },
  modalTitle: {
    color: palette.onSurface,
    marginBottom: spacing.sm,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  option: {
    borderBottomColor: palette.border,
    borderBottomWidth: 1,
    paddingVertical: spacing.md,
  },
  optionLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  selectButton: {
    alignItems: "center",
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  selectButtonLabel: {
    color: palette.onSurface,
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
  },
  });
}
