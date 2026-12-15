import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { OutlinedInput } from "@/components/forms/OutlinedInput";
import { getCartLineId } from "../cartLineIdentity";
import { Text } from "react-native-paper";

import { ClearCartConfirmationDialog } from "@/features/pos/components/ClearCartConfirmationDialog";
import { filterShippingAddresses } from "@/features/pos/shippingAddressSearch";
import { PosCustomerComboBox } from "@/features/pos/components/PosCustomerComboBox";
import type { PosCustomerComboBoxHandle } from "@/features/pos/components/PosCustomerComboBox";
import { PosCartBody, PosCartFooter, PosCartHeader } from "@/features/pos/components/PosCartLayout";
import { ManagerPinApprovalDialog } from "@/features/pos/components/ManagerPinApprovalDialog";
import { PosPriceListPickerSheet } from "@/features/pos/components/PosPriceListPickerSheet";
import { PosUomPickerSheet } from "@/features/pos/components/PosUomPickerSheet";
import { formatPosCurrency } from "@/features/pos/currency";
import { BatchAllocationEditor, SerialAllocationEditor } from "@/features/pos/components/StockAllocationEditors";
import { usePosCustomerLoyalty } from "@/features/pos/hooks/usePosCustomerLoyalty";
import { useToast } from "@/components/feedback/ToastProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { useAppearance } from "@/theme/AppearanceProvider";
import {
  PosBatchAllocation,
  PosCartItem,
  PosCartTax,
  PosCartTotals,
  PosCustomerShippingAddress,
  PosCustomerSearchResult,
  PosOrderType,
  PosPricingOverride,
  PosPriceList,
  PosSaleCustomer,
  PosSerialAllocation,
} from "@/features/pos/types";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";

type PosCartScreenProps = {
  allowCustomerCreation: boolean;
  allowDiscountChange?: boolean;
  allowPriceListSwitching?: boolean;
  allowRateChange?: boolean;
  currency: string;
  currencyPrecision?: number;
  error: string | null;
  hasPendingHold?: boolean;
  holdError?: string | null;
  isHolding?: boolean;
  isUpdating: boolean;
  items: PosCartItem[];
  onBack: () => void;
  onCheckout: () => void;
  onSelectSaleCustomer: (customer: PosCustomerSearchResult) => void;
  customerShippingAddresses?: PosCustomerShippingAddress[];
  customerShippingAddressesLoading?: boolean;
  shippingAddressName?: string;
  onSelectShippingAddress?: (addressName: string) => void;
  onSelectPriceList?: (priceList?: string) => void;
  onClear: (managerPinToken?: string) => void | Promise<void>;
  onHold?: () => Promise<{ name: string } | null>;
  onRemove: (itemCode: string) => void;
  onDuplicateItem?: (lineId: string) => void;
  onRetry: () => void;
  onUpdateBatchAllocations?: (
    itemCode: string,
    allocations: PosBatchAllocation[],
  ) => void;
  onUpdateItemNote?: (itemCode: string, note: string) => void;
  onUpdatePricing?: (itemCode: string, override?: PosPricingOverride) => void;
  onUpdateQuantity: (itemCode: string, quantity: number) => void;
  onUpdateSerialAllocations?: (
    itemCode: string,
    allocations: PosSerialAllocation[],
  ) => void;
  onUpdateUom?: (itemCode: string, uom: string) => void;
  orderType: PosOrderType;
  posProfile?: string;
  priceList?: string;
  priceListOptions?: PosPriceList[];
  requireManagerPinForItemRemoval?: boolean;
  requiresCustomer: boolean;
  needsPricing?: boolean;
  showHeader?: boolean;
  sourceInvoice?: { doctype: string; name: string } | null;
  defaultPriceList?: string | null;
  resolvedPriceList?: string;
  saleCustomer: PosSaleCustomer | null;
  subtotal: number;
  taxes: PosCartTax[];
  totals: PosCartTotals;
};

function formatCurrency(amount: number, currency: string, precision = 2) {
  return formatPosCurrency(amount, currency, precision);
}

function shippingAddressText(address?: PosCustomerShippingAddress) {
  if (!address) return "";
  return (
    address.formatted_address ||
    [address.address_line1, address.city, address.state]
      .filter(Boolean)
      .join(", ")
  );
}

function pricingRuleLabel(pricingRules: PosCartItem["pricing_rules"]) {
  if (Array.isArray(pricingRules))
    return pricingRules.filter(Boolean).join(", ");
  return pricingRules?.trim() || "";
}

function pricingOverrideLabel(
  override: PosPricingOverride,
  currency: string,
  precision: number,
) {
  if (override.type === "rate")
    return `rate set to ${formatCurrency(override.value, currency, precision)}`;
  if (override.type === "discount_percentage")
    return `${override.value}% discount`;
  return `${formatCurrency(override.value, currency, precision)} discount`;
}

function PricingEditor({
  allowDiscountChange,
  allowRateChange,
  disabled,
  item,
  onUpdate,
}: {
  allowDiscountChange: boolean;
  allowRateChange: boolean;
  currency: string;
  currencyPrecision: number;
  disabled: boolean;
  item: PosCartItem;
  onUpdate: (override?: PosPricingOverride) => void;
}) {
  const palette = useSellingPalette();
  const styles = createStyles(palette);
  const [rate, setRate] = useState(String(item.rate));
  const [discountPercentage, setDiscountPercentage] = useState(
    String(item.discount_percentage || 0),
  );
  const [discountAmount, setDiscountAmount] = useState(
    String(item.discount_amount || 0),
  );
  const [error, setError] = useState<string | null>(null);

  function apply(type: PosPricingOverride["type"], rawValue: string) {
    const value = Number(rawValue);
    if (
      !rawValue.trim() ||
      !Number.isFinite(value) ||
      value < 0 ||
      (type === "discount_percentage" && value > 100)
    ) {
      setError(
        type === "discount_percentage"
          ? "Enter a discount from 0 to 100%."
          : "Enter a valid non-negative amount.",
      );
      return;
    }
    setError(null);
    const current = type === "rate" ? item.rate : type === "discount_percentage" ? item.discount_percentage || 0 : item.discount_amount || 0;
    if (value === Number(current)) return;
    onUpdate({ type, value });
  }

  function updateDiscountPercentage(value: string) {
    setDiscountPercentage(value);
    const percentage = Number(value);
    if (value && Number.isFinite(percentage))
      setDiscountAmount(
        String(
          Math.round((item.price_list_rate ?? item.rate) * percentage) / 100,
        ),
      );
  }

  function updateDiscountAmount(value: string) {
    setDiscountAmount(value);
    const amount = Number(value);
    const priceListRate = item.price_list_rate ?? item.rate;
    if (value && Number.isFinite(amount) && priceListRate > 0)
      setDiscountPercentage(
        String(Math.round((amount / priceListRate) * 10000) / 100),
      );
  }

  if (!allowRateChange && !allowDiscountChange) return null;
  return (
    <View style={styles.pricingEditor}>
      {allowRateChange ? (
        <View style={styles.pricingField}>
          <View style={styles.pricingInputRow}>
            <OutlinedInput label="Selling rate" palette={palette}
              accessibilityLabel={`Selling rate for ${item.item_name}`}
              editable={!disabled}
              inputMode="decimal"
              keyboardType="decimal-pad"
              onChangeText={setRate}
              style={styles.pricingInput}
              value={rate}
            />
            <Pressable
              accessibilityLabel={`Apply selling rate for ${item.item_name}`}
              disabled={disabled || Number(rate) === Number(item.rate)}
              onPress={() => apply("rate", rate)}
              style={[
                styles.pricingApplyButton,
                (disabled || Number(rate) === Number(item.rate)) && styles.controlDisabled,
              ]}
            >
              <Text style={styles.pricingApplyLabel}>Apply</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {allowDiscountChange ? (
        <View style={styles.pricingFields}>
          <View style={styles.pricingField}>
            <View style={styles.pricingInputRow}>
              <OutlinedInput label="Discount %" palette={palette}
                accessibilityLabel={`Discount percentage for ${item.item_name}`}
                editable={!disabled}
                inputMode="decimal"
                keyboardType="decimal-pad"
                onChangeText={updateDiscountPercentage}
                style={styles.pricingInput}
                value={discountPercentage}
              />
              <Pressable
                accessibilityLabel={`Apply discount percentage for ${item.item_name}`}
                disabled={disabled}
                onPress={() => apply("discount_percentage", discountPercentage)}
                style={[
                  styles.pricingApplyButton,
                  disabled && styles.controlDisabled,
                ]}
              >
                <Text style={styles.pricingApplyLabel}>Apply</Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.pricingField}>
            <View style={styles.pricingInputRow}>
              <OutlinedInput label="Discount amount" palette={palette}
                accessibilityLabel={`Discount amount for ${item.item_name}`}
                editable={!disabled}
                inputMode="decimal"
                keyboardType="decimal-pad"
                onChangeText={updateDiscountAmount}
                style={styles.pricingInput}
                value={discountAmount}
              />
              <Pressable
                accessibilityLabel={`Apply discount amount for ${item.item_name}`}
                disabled={disabled}
                onPress={() => apply("discount_amount", discountAmount)}
                style={[
                  styles.pricingApplyButton,
                  disabled && styles.controlDisabled,
                ]}
              >
                <Text style={styles.pricingApplyLabel}>Apply</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
      {error ? <Text style={styles.pricingError}>{error}</Text> : null}
    </View>
  );
}


function CartLine({
  allowDiscountChange,
  allowRateChange,
  currency,
  currencyPrecision,
  disabled,
  item,
  orderType,
  onOpenUomPicker,
  onDuplicate,
  otherStockQty = 0,
  onRemove,
  onUpdateBatchAllocations,
  onUpdateNote,
  onUpdatePricing,
  onUpdateQuantity,
  onUpdateSerialAllocations,
  posProfile,
}: {
  allowDiscountChange: boolean;
  allowRateChange: boolean;
  currency: string;
  currencyPrecision: number;
  disabled: boolean;
  item: PosCartItem;
  orderType: PosOrderType;
  onOpenUomPicker: () => void;
  onDuplicate?: () => void;
  otherStockQty?: number;
  onRemove: () => void;
  onUpdateBatchAllocations: (allocations: PosBatchAllocation[]) => void;
  onUpdateNote: (note: string) => void;
  onUpdatePricing: (override?: PosPricingOverride) => void;
  onUpdateQuantity: (quantity: number) => void;
  onUpdateSerialAllocations: (allocations: PosSerialAllocation[]) => void;
  posProfile?: string;
}) {
  const palette = useSellingPalette();
  const { width } = useWindowDimensions();
  const compact = width < 600;
  const styles = createStyles(palette, compact);
  const [draftQuantity, setDraftQuantity] = useState(String(item.qty));
  const draftQuantityRef = useRef(String(item.qty));
  const quantityInputFocusedRef = useRef(false);
  const quantityDraftDirtyRef = useRef(false);
  const [draftNote, setDraftNote] = useState(item.item_note || "");
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [batchExpanded, setBatchExpanded] = useState(false);
  const [serialExpanded, setSerialExpanded] = useState(false);
  const [noteExpanded, setNoteExpanded] = useState(false);
  const availableQuantity =
    item.is_stock_item &&
    !item.allow_negative_stock &&
    item.available_qty !== null
      ? item.available_qty / Number(item.conversion_factor || 1)
      : null;
  const maximum = orderType === "Order" || availableQuantity === null ? null
    : Math.max(0, availableQuantity - otherStockQty / Number(item.conversion_factor || 1));
  const isCarton = item.uom?.trim().toLowerCase() === "carton";
  const displayedMaximum =
    availableQuantity === null
      ? null
      : isCarton
        ? Math.floor(availableQuantity + 1e-9)
        : Number(availableQuantity.toFixed(3));
  const availableUom = isCarton ? "Cartons" : item.uom || "units";
  const itemDisabled = disabled || Boolean(item.is_free_item);
  const pricingRule = pricingRuleLabel(item.pricing_rules);
  const hasRuleDiscount = Boolean(
    item.price_list_rate &&
    item.price_list_rate > item.rate &&
    (pricingRule || item.discount_amount || item.discount_percentage),
  );
  const uomOptions = (item.uoms || []).filter(
    (option, index, options) =>
      options.findIndex((candidate) => candidate.uom === option.uom) === index,
  );
  const canChangeUom = !item.is_free_item && uomOptions.length > 1;
  const isBatchTracked = Boolean(item.has_batch_no && !item.has_serial_no);
  const isSerialTracked = Boolean(item.has_serial_no);
  const canExpandDetails =
    !item.is_free_item ||
    Boolean(
      item.description ||
        item.item_tax_template ||
        pricingRule ||
        hasRuleDiscount ||
        item.bundle_items?.length,
    );

  useEffect(() => {
    if (disabled) return;
    const sync = setTimeout(() => {
      const nextQuantity = String(item.qty);
      draftQuantityRef.current = nextQuantity;
      quantityDraftDirtyRef.current = false;
      setDraftQuantity(nextQuantity);
    }, 0);
    return () => clearTimeout(sync);
  }, [disabled, item.qty]);

  function changeQuantity(value: string) {
    if (!/^\d*\.?\d*$/.test(value)) return;
    draftQuantityRef.current = value;
    quantityDraftDirtyRef.current = true;
    setDraftQuantity(value);
  }

  const commitQuantity = useCallback(() => {
    if (!quantityDraftDirtyRef.current) return;
    const quantity = Number(draftQuantityRef.current);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      const restoredQuantity = String(item.qty);
      draftQuantityRef.current = restoredQuantity;
      quantityDraftDirtyRef.current = false;
      setDraftQuantity(restoredQuantity);
      return;
    }
    quantityDraftDirtyRef.current = false;
    if (quantity === item.qty) return;
    onUpdateQuantity(quantity);
    // A locally rejected edit never changes item.qty, so restore its input
    // here rather than waiting for a server response or a prop change.
    if (maximum !== null && quantity > maximum) {
      draftQuantityRef.current = String(item.qty);
      setDraftQuantity(String(item.qty));
    }
  }, [item.qty, maximum, onUpdateQuantity]);

  useEffect(() => {
    const subscription = Keyboard.addListener("keyboardDidHide", () => {
      if (quantityInputFocusedRef.current) commitQuantity();
    });
    return () => subscription.remove();
  }, [commitQuantity]);

  function saveNote() {
    const note = draftNote.trim();
    if (note !== (item.item_note || "")) onUpdateNote(note);
  }

  return (
    <View style={styles.item}>
      <View style={styles.itemHeader}>
        <Pressable
          accessibilityLabel={`${detailsExpanded ? "Hide" : "View"} details for ${item.item_name}`}
          accessibilityRole={canExpandDetails ? "button" : undefined}
          disabled={!canExpandDetails}
          onPress={() => setDetailsExpanded((current) => !current)}
          style={styles.itemMain}
        >
          <View style={styles.itemMainText}>
            <View style={styles.itemNameRow}>
              <Text numberOfLines={2} style={styles.itemName}>
                {item.item_name}
              </Text>
              {item.is_free_item ? (
                <Text style={styles.freeBadge}>Free item</Text>
              ) : null}
              {item.is_product_bundle ? (
                <Text style={styles.bundleBadge}>Bundle</Text>
              ) : null}
            </View>
            <Text numberOfLines={1} style={styles.itemCode}>{item.item_code}</Text>
          </View>
          {canExpandDetails ? (
            <MaterialCommunityIcons
              color={palette.onSurfaceMuted}
              name={detailsExpanded ? "chevron-up" : "chevron-down"}
              size={20}
            />
            ) : null}
        </Pressable>
        <Pressable
          accessibilityLabel={`Remove ${item.item_name} from cart`}
          disabled={itemDisabled}
          onPress={onRemove}
          style={[styles.removeButton, itemDisabled && styles.controlDisabled]}
        >
          <MaterialCommunityIcons
            color={palette.error}
            name="trash-can-outline"
            size={19}
          />
        </Pressable>
      </View>
      <View style={styles.itemFooter}>
        <View style={styles.quantityControl}>
          <Pressable
            accessibilityLabel={`Decrease quantity for ${item.item_name}`}
            disabled={itemDisabled}
            onPress={() => onUpdateQuantity(item.qty - 1)}
            style={[
              styles.quantityButton,
              itemDisabled && styles.controlDisabled,
            ]}
          >
            <MaterialCommunityIcons
              color={palette.onSurface}
              name="minus"
              size={compact ? 16 : 18}
            />
          </Pressable>
          <TextInput
            accessibilityLabel={`Quantity for ${item.item_name}`}
            inputMode="decimal"
            keyboardType="decimal-pad"
            editable={!itemDisabled}
            onBlur={() => {
              quantityInputFocusedRef.current = false;
              commitQuantity();
            }}
            onChangeText={changeQuantity}
            onFocus={() => {
              quantityInputFocusedRef.current = true;
            }}
            onSubmitEditing={commitQuantity}
            selectTextOnFocus
            style={[styles.quantityInput, { width: Math.max(40, Math.min(104, draftQuantity.length * 9 + 16)) }]}
            value={draftQuantity}
          />
          <Pressable
            accessibilityLabel={`Increase quantity for ${item.item_name}`}
            disabled={itemDisabled || (maximum !== null && item.qty + 1 > maximum)}
            onPress={() => onUpdateQuantity(item.qty + 1)}
            style={[
              styles.quantityButton,
              (itemDisabled || (maximum !== null && item.qty + 1 > maximum)) &&
                styles.quantityButtonDisabled,
            ]}
          >
            <MaterialCommunityIcons
              color={palette.onSurface}
              name="plus"
              size={compact ? 16 : 18}
            />
          </Pressable>
        </View>
        {canChangeUom ? <Pressable accessibilityRole="button" accessibilityLabel={`Change unit for ${item.item_name}`}
          disabled={itemDisabled} onPress={onOpenUomPicker} style={styles.inlineUnit}>
          <Text style={styles.uomValue}>{item.uom || item.stock_uom || "Unit"}</Text>
          <MaterialCommunityIcons name="chevron-down" color={palette.onSurfaceMuted} size={16}/>
        </Pressable> : <Text style={styles.uomValue}>{item.uom || item.stock_uom}</Text>}
        <View style={styles.lineTotal}>
          <Text style={styles.lineTotalLabel}>
            {item.qty} × {formatCurrency(item.rate, currency, currencyPrecision)}
          </Text>
          <Text style={styles.lineTotalAmount}>
            {formatCurrency(
              item.amount ?? item.qty * item.rate,
              currency,
              currencyPrecision,
            )}
          </Text>
        </View>
      </View>
      {detailsExpanded ? (
        <View
          accessibilityLabel={`Details for ${item.item_name}`}
          style={styles.detailsPanel}
        >
          {item.description?.trim() ? (
            <Text style={styles.description}>{item.description.trim()}</Text>
          ) : null}
          {displayedMaximum !== null || item.item_tax_template ? (
            <Text style={styles.itemContext}>
              {[displayedMaximum !== null ? `Available: ${displayedMaximum} ${availableUom}` : null, item.item_tax_template ? `Tax: ${item.item_tax_template}` : null].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
          {pricingRule ? (
            <Text style={styles.pricingRule}>
              Promotion applied: {pricingRule}
              {item.discount_percentage ? ` · ${item.discount_percentage}% off` : ""}
            </Text>
          ) : null}
          {item.is_product_bundle && item.bundle_items?.length ? (
            <Text style={styles.itemContext}>
              Includes {item.bundle_items.length} bundle component
              {item.bundle_items.length === 1 ? "" : "s"}.
            </Text>
          ) : null}
          <PricingEditor
            allowDiscountChange={allowDiscountChange}
            allowRateChange={allowRateChange}
            currency={currency}
            currencyPrecision={currencyPrecision}
            disabled={itemDisabled}
            item={item}
            key={`${item.rate}-${item.discount_percentage || 0}-${item.discount_amount || 0}`}
            onUpdate={onUpdatePricing}
          />
          <View style={styles.itemActions}>
          {item.pricing_override && (allowRateChange || allowDiscountChange) ? (
            <Pressable accessibilityRole="button"
              accessibilityLabel={`Reset manual price for ${item.item_name}`}
              disabled={itemDisabled} onPress={() => onUpdatePricing(undefined)}
              style={[styles.pricingResetButton, itemDisabled && styles.controlDisabled]}>
              <Text style={styles.pricingResetLabel}>Reset pricing</Text>
            </Pressable>
          ) : null}
          {onDuplicate && !item.is_free_item ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Duplicate line for ${item.item_name}`}
              disabled={itemDisabled} onPress={onDuplicate}
              style={[styles.pricingResetButton, itemDisabled && styles.controlDisabled]}>
              <View style={styles.itemActionContent}>
                <MaterialCommunityIcons name="content-copy" size={16} color={palette.onSurfaceMuted} />
                <Text style={styles.noteLabel}>Duplicate line</Text>
              </View>
            </Pressable>
          ) : null}
          </View>
          {item.pricing_override ? (
            <Text style={styles.pricingAudit}>
              Custom price ·{" "}
              {pricingOverrideLabel(
                item.pricing_override,
                currency,
                currencyPrecision,
              )}
            </Text>
          ) : null}
          {isBatchTracked ? (
            <View style={styles.batchSection}>
              <Pressable
                accessibilityLabel={`${batchExpanded ? "Hide" : "Edit"} batch allocation for ${item.item_name}`}
                disabled={itemDisabled}
                onPress={() => setBatchExpanded((current) => !current)}
                style={styles.batchSectionHeader}
              >
                <View style={styles.batchHeading}>
                  <Text style={styles.batchSectionTitle}>Batches</Text>
                  <Text style={styles.batchSectionMeta}>
                    {item.batch_allocations?.length
                      ? `${item.batch_allocations.length} batch${item.batch_allocations.length === 1 ? "" : "es"} selected`
                      : "Automatic allocation"}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  color={palette.onSurfaceMuted}
                  name={batchExpanded ? "chevron-up" : "chevron-down"}
                  size={20}
                />
              </Pressable>
              {batchExpanded ? (
                <BatchAllocationEditor
                  disabled={itemDisabled}
                  ignoreStock={orderType === "Order"}
                  item={item}
                  key={`${item.qty}-${item.conversion_factor || 1}-${JSON.stringify(item.batch_allocations || [])}`}
                  onSave={onUpdateBatchAllocations}
                  posProfile={posProfile}
                />
              ) : null}
            </View>
          ) : null}
          {isSerialTracked ? (
            <View style={styles.serialSection}>
              <Pressable
                accessibilityLabel={`${serialExpanded ? "Hide" : "Edit"} serial numbers for ${item.item_name}`}
                disabled={itemDisabled}
                onPress={() => setSerialExpanded((current) => !current)}
                style={styles.serialSectionHeader}
              >
                <View style={styles.batchHeading}>
                  <Text style={styles.serialSectionTitle}>Serial numbers</Text>
                  <Text style={styles.serialSectionMeta}>
                    {item.serial_allocations?.length || 0} of{" "}
                    {item.qty * Number(item.conversion_factor || 1)} selected
                  </Text>
                </View>
                <MaterialCommunityIcons
                  color={palette.onSurfaceMuted}
                  name={serialExpanded ? "chevron-up" : "chevron-down"}
                  size={20}
                />
              </Pressable>
              {serialExpanded ? (
                <SerialAllocationEditor
                  disabled={itemDisabled}
                  item={item}
                  key={`${item.qty}-${item.conversion_factor || 1}-${JSON.stringify(item.serial_allocations || [])}`}
                  onSave={onUpdateSerialAllocations}
                  posProfile={posProfile}
                />
              ) : null}
            </View>
          ) : null}
          <View style={styles.noteEditor}>
            <Pressable
              accessibilityLabel={`${noteExpanded ? "Hide" : "Edit"} note for ${item.item_name}`}
              onPress={() => setNoteExpanded((current) => !current)}
              style={styles.noteHeader}
            >
              <View style={styles.noteHeaderContent}>
                <Text style={styles.noteLabel}>{draftNote.trim() ? "Note" : "Add note"}</Text>
                {draftNote.trim() ? <Text numberOfLines={1} style={styles.notePreview}>{draftNote.trim()}</Text> : null}
              </View>
              <MaterialCommunityIcons
                color={palette.onSurfaceMuted}
                name={noteExpanded ? "chevron-up" : "chevron-down"}
                size={20}
              />
            </Pressable>
            {noteExpanded ? (
              <View style={styles.noteContent}>
                <TextInput
                  accessibilityLabel={`Note for ${item.item_name}`}
                  editable={!disabled}
                  maxLength={500}
                  multiline
                  onBlur={saveNote}
                  onChangeText={setDraftNote}
                  placeholder="Add packing, handling, or cashier notes…"
                  placeholderTextColor={palette.onSurfaceMuted}
                  style={styles.noteInput}
                  value={draftNote}
                />
                <Text style={styles.noteCount}>{draftNote.length}/500</Text>
              </View>
            ) : null}
          </View>
          {item.bundle_items?.length ? (
            <View style={styles.bundleComponents}>
              <Text style={styles.bundleComponentsTitle}>
                Bundle components
              </Text>
              {item.bundle_items.map((component, index) => (
                <View
                  key={`${component.item_code}-${index}`}
                  style={styles.bundleComponentRow}
                >
                  <Text style={styles.bundleComponentName}>
                    {component.item_name || component.item_code}
                  </Text>
                  <Text style={styles.bundleComponentQuantity}>
                    ×{component.qty ?? 0} {component.uom || ""}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function PosCartScreen({
  allowCustomerCreation,
  allowDiscountChange = false,
  allowPriceListSwitching = false,
  allowRateChange = false,
  currency,
  currencyPrecision = 2,
  error,
  hasPendingHold = false,
  holdError,
  isHolding = false,
  isUpdating,
  items,
  onBack,
  onCheckout,
  onClear,
  onHold,
  onRemove,
  onRetry,
  onSelectPriceList,
  onSelectSaleCustomer,
  customerShippingAddresses = [],
  customerShippingAddressesLoading = false,
  shippingAddressName = "",
  onSelectShippingAddress,
  onUpdateBatchAllocations,
  onUpdateItemNote,
  onDuplicateItem,
  onUpdatePricing,
  onUpdateQuantity,
  onUpdateSerialAllocations,
  onUpdateUom,
  orderType,
  posProfile,
  priceList,
  priceListOptions = [],
  defaultPriceList: profileDefaultPriceList,
  resolvedPriceList,
  requireManagerPinForItemRemoval = false,
  requiresCustomer,
  needsPricing = false,
  showHeader = true,
  saleCustomer,
  sourceInvoice,
  subtotal,
  taxes,
  totals,
}: PosCartScreenProps) {
  const { appearance } = useAppearance();
  const palette = useSellingPalette();
  const toast = useToast();
  const styles = createStyles(palette);
  useEffect(() => {
    if (error) {
      toast.error(error, {
        dedupeKey: `cart-error:${error}`,
        title: "Cart update failed",
      });
    }
  }, [error, toast]);
  useEffect(() => {
    if (holdError) {
      toast.error(holdError, { title: "Could not hold sale" });
    }
  }, [holdError, toast]);
  const displayCurrency = (amount: number, amountCurrency = currency) =>
    formatCurrency(amount, amountCurrency, currencyPrecision);
  const [clearConfirmationVisible, setClearConfirmationVisible] =
    useState(false);
  const [clearApproval, setClearApproval] = useState(false);
  const [clearing, setClearing] = useState(false);
  const clearingRef = useRef(false);
  async function discard(token?: string) {
    if (clearingRef.current) return;
    clearingRef.current = true;
    setClearing(true);
    try {
      await onClear(token);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Clear was not confirmed. Your cart is still here.");
    } finally {
      clearingRef.current = false;
      setClearing(false);
    }
  }
  const [shippingAddressPickerVisible, setShippingAddressPickerVisible] =
    useState(false);
  const [showRequiredFields, setShowRequiredFields] = useState(false);
  const [shippingAddressQuery, setShippingAddressQuery] = useState("");
  const shippingAddressInputRef = useRef<TextInput>(null);
  const phoneLayout = useWindowDimensions().width < 600;
  const customerComboRef = useRef<PosCustomerComboBoxHandle>(null);
  const [priceListPickerVisible, setPriceListPickerVisible] = useState(false);
  const [uomPickerItem, setUomPickerItem] = useState<PosCartItem | null>(null);
  const [managerPinItem, setManagerPinItem] = useState<PosCartItem | null>(
    null,
  );
  const customerLoyalty = usePosCustomerLoyalty(
    saleCustomer?.customer,
    posProfile,
  );
  const defaultPriceList = saleCustomer?.defaultPriceList || undefined;
  const activePriceList =
    resolvedPriceList || priceList || defaultPriceList || profileDefaultPriceList;
  const selectedShippingAddress =
    customerShippingAddresses.find(
      (address) => address.name === shippingAddressName,
    );
  const matchingShippingAddresses = filterShippingAddresses(
    customerShippingAddresses,
    shippingAddressQuery,
  );
  function dismissShippingAddressPicker() {
    setShippingAddressPickerVisible(false);
    setShippingAddressQuery("");
    Keyboard.dismiss();
  }
  const isCartBusy = isUpdating || isHolding || hasPendingHold || clearing;
  const canHold = Boolean(onHold);
  const missingCustomer = requiresCustomer || !saleCustomer?.customer;

  function proceedToCheckout() {
    if (missingCustomer) {
      setShowRequiredFields(true);
      return;
    }
    onCheckout();
  }

  async function holdCart() {
    const heldInvoice = await onHold?.();
    void heldInvoice;
  }

  return (
    <View
      onTouchStart={() => {
        customerComboRef.current?.dismiss();
        if (shippingAddressPickerVisible) dismissShippingAddressPicker();
      }}
      style={styles.screen}
    >
      {showHeader && <PosCartHeader subtitle={`${items.length} ${items.length === 1 ? "line" : "lines"}`} onBack={onBack} />}
      <PosCartBody>
          <View style={styles.customerSection}>
          <View style={styles.requiredField}>
            <PosCustomerComboBox
              borderLabel={<Text style={styles.customerBorderLabel} testID="cart-customer-label">Customer <Text style={styles.requiredStar}>*</Text></Text>}
              showIcon
              accessibilityLabel="Search cart customers"
              allowCustomerCreation={allowCustomerCreation}
              disabled={isCartBusy}
              floatingOptions
              invalid={showRequiredFields && missingCustomer}
              onOpen={() => {
                setShippingAddressPickerVisible(false);
                setShippingAddressQuery("");
              }}
              onSelect={(customer) => {
                dismissShippingAddressPicker();
                onSelectSaleCustomer(customer);
              }}
              posProfile={posProfile}
              ref={customerComboRef}
              selectedCustomer={saleCustomer}
            />
          </View>
          <View
            onTouchStart={(event) => {
              customerComboRef.current?.dismiss();
              event.stopPropagation();
            }}
            style={[styles.shippingAddressCombo, phoneLayout && styles.shippingAddressCompact]}
          >
            <Text pointerEvents="none" numberOfLines={1}
              style={[styles.requiredFieldLabel, phoneLayout && styles.customerBorderLabel, phoneLayout && styles.shippingAddressBorderLabel]}
              testID="cart-shipping-address-label">
              Shipping address
            </Text>
            <View
              testID="cart-shipping-address-input-row"
              style={[
                styles.shippingAddressSelector,
                (isCartBusy || !saleCustomer) && styles.controlDisabled,
              ]}
            >
              <TextInput
                ref={shippingAddressInputRef}
                accessibilityLabel="Search shipping addresses"
                autoCorrect={false}
                editable={!isCartBusy && Boolean(saleCustomer)}
                onChangeText={(value) => {
                  if (selectedShippingAddress) onSelectShippingAddress?.("");
                  setShippingAddressQuery(value);
                  setShippingAddressPickerVisible(true);
                }}
                onFocus={() => {
                  setShippingAddressQuery("");
                  setShippingAddressPickerVisible(true);
                }}
                placeholder={saleCustomer ? "Search and select an address" : "Select a customer first"}
                placeholderTextColor={palette.onSurfaceMuted}
                selection={shippingAddressPickerVisible ? undefined : { start: 0, end: 0 }}
                style={[styles.shippingAddressSearchInput, phoneLayout && { fontSize: typography.size.small }]}
                value={
                  shippingAddressPickerVisible
                    ? shippingAddressQuery
                    : shippingAddressText(selectedShippingAddress) ||
                      selectedShippingAddress?.address_title ||
                      selectedShippingAddress?.name ||
                      ""
                }
              />
              <Pressable
                accessibilityLabel={
                  shippingAddressPickerVisible
                    ? "Close shipping address options"
                    : "Show shipping address options"
                }
                disabled={isCartBusy || !saleCustomer}
                onPress={() => {
                  if (shippingAddressPickerVisible) dismissShippingAddressPicker();
                  else shippingAddressInputRef.current?.focus();
                }}
              >
                <MaterialCommunityIcons
                  color={palette.onSurfaceMuted}
                  name={shippingAddressPickerVisible ? "chevron-up" : "chevron-down"}
                  size={20}
                />
              </Pressable>
            </View>
            {shippingAddressPickerVisible && saleCustomer ? (
              <ScrollView
                contentContainerStyle={styles.shippingAddressOptions}
                keyboardShouldPersistTaps="always"
                nestedScrollEnabled
                style={styles.shippingAddressOptionsList}
                testID="cart-shipping-address-options"
              >
                {matchingShippingAddresses.map((address) => (
                  <Pressable
                    accessibilityLabel={`Select shipping address ${address.address_title || address.name}`}
                    key={address.name}
                    onPress={() => {
                      onSelectShippingAddress?.(address.name);
                      dismissShippingAddressPicker();
                    }}
                    style={styles.shippingAddressOption}
                  >
                    <Text style={styles.shippingAddressTitle}>
                      {address.address_title || address.name}
                    </Text>
                    <Text style={styles.customerSelectorMeta}>
                      {shippingAddressText(address)}
                    </Text>
                  </Pressable>
                ))}
                {!matchingShippingAddresses.length ? (
                  <Text style={styles.customerSelectorMeta}>
                    {customerShippingAddressesLoading
                      ? "Loading shipping addresses…"
                      : customerShippingAddresses.length
                        ? "No matching shipping addresses."
                        : "No saved shipping addresses for this customer."}
                  </Text>
                ) : null}
              </ScrollView>
            ) : null}
          </View>
          {saleCustomer && customerLoyalty.isLoading ? (
            <Text style={styles.loyaltyLoading}>Checking loyalty balance…</Text>
          ) : null}
          {saleCustomer && customerLoyalty.error ? (
            <Text style={styles.loyaltyError}>
              Loyalty details are unavailable right now. You can continue the
              sale and try again later.
            </Text>
          ) : null}
          {saleCustomer && customerLoyalty.data?.enrolled ? (
            <View
              accessibilityLabel="Customer loyalty status"
              style={styles.loyaltyCard}
            >
              <MaterialCommunityIcons
                color={palette.primary}
                name="star-circle-outline"
                size={21}
              />
              <View style={styles.loyaltyContent}>
                <Text style={styles.loyaltyTitle}>
                  {customerLoyalty.data.program || "Loyalty"}
                  {customerLoyalty.data.tier
                    ? ` · ${customerLoyalty.data.tier}`
                    : ""}
                </Text>
                <Text style={styles.loyaltyMeta}>
                  {Math.max(
                    Math.floor(customerLoyalty.data.points || 0),
                    0,
                  ).toLocaleString()}{" "}
                  points available
                  {customerLoyalty.data.redemption_value
                    ? ` · ${displayCurrency(customerLoyalty.data.redemption_value, customerLoyalty.data.currency || currency)}`
                    : ""}
                </Text>
              </View>
            </View>
          ) : null}
          {allowPriceListSwitching && priceListOptions.length ? (
            <Pressable
              accessibilityLabel="Select price list for this sale"
              disabled={isCartBusy}
              onPress={() => setPriceListPickerVisible(true)}
              style={[
                styles.priceListSelector,
                isCartBusy && styles.controlDisabled,
              ]}
            >
              <View>
                <Text style={styles.priceListValue}>
                  {activePriceList || "Profile default"}
                  {activePriceList === profileDefaultPriceList ? " (Default)" : ""}
                </Text>
              </View>
              <MaterialCommunityIcons
                color={palette.onSurfaceMuted}
                name="chevron-down"
                size={20}
              />
            </Pressable>
          ) : null}
          </View>
      {items.length ? (
        <>
          <View style={styles.itemList}>
            {items.map((item) => (
              <CartLine
                allowDiscountChange={allowDiscountChange}
                allowRateChange={allowRateChange}
                currency={currency}
                currencyPrecision={currencyPrecision}
                disabled={isCartBusy}
                item={item}
                otherStockQty={items.filter(row => row !== item && row.item_code === item.item_code && !row.is_free_item)
                  .reduce((total, row) => total + row.qty * Number(row.conversion_factor || 1), 0)}
                orderType={orderType}
                key={getCartLineId(item)}
                onOpenUomPicker={() => setUomPickerItem(item)}
                onDuplicate={onDuplicateItem ? () => onDuplicateItem(getCartLineId(item)) : undefined}
                onRemove={() =>
                  requireManagerPinForItemRemoval
                    ? setManagerPinItem(item)
                    : onRemove(getCartLineId(item))
                }
                onUpdateBatchAllocations={(allocations) =>
                  onUpdateBatchAllocations?.(getCartLineId(item), allocations)
                }
                onUpdateNote={(note) =>
                  onUpdateItemNote?.(getCartLineId(item), note)
                }
                onUpdatePricing={(override) =>
                  onUpdatePricing?.(getCartLineId(item), override)
                }
                onUpdateQuantity={(quantity) =>
                  onUpdateQuantity(getCartLineId(item), quantity)
                }
                onUpdateSerialAllocations={(allocations) =>
                  onUpdateSerialAllocations?.(getCartLineId(item), allocations)
                }
                posProfile={posProfile}
              />
            ))}
          </View>
          {isUpdating ? (
            <Text style={styles.updatingText}>Updating cart…</Text>
          ) : null}
          {isHolding ? (
            <Text style={styles.updatingText}>Holding cart…</Text>
          ) : null}
          {holdError ? (
            <View style={styles.errorState}>
              <Text style={styles.errorText}>{holdError}</Text>
              <Pressable
                accessibilityLabel="Retry holding cart"
                disabled={isCartBusy}
                onPress={() => void holdCart()}
                style={styles.retryButton}
              >
                <Text style={styles.retryButtonLabel}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
          {error ? (
            <View style={styles.errorState}>
              <Text style={styles.errorText}>
                {needsPricing ? "Your cart is retained. Check the items or retry pricing before checkout." :
                  "That cart change could not be applied. Your last valid cart is still shown. Reduce the quantity or try again."}
              </Text>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                accessibilityLabel="Retry updating cart"
                disabled={isCartBusy}
                onPress={onRetry}
                style={styles.retryButton}
              >
                <Text style={styles.retryButtonLabel}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
        </>
      ) : (
        <View style={styles.emptyState}>
          <MaterialCommunityIcons
            color={palette.onSurfaceMuted}
            name="cart-outline"
            size={24}
          />
          <Text style={styles.emptyTitle}>Your cart is empty</Text>
          <Text style={styles.emptyText}>
            Select a product or scan a barcode to begin.
          </Text>
          {error ? (
            <View style={styles.errorState}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                accessibilityLabel="Retry adding item to cart"
                disabled={false}
                onPress={onRetry}
                style={styles.retryButton}
              >
                <Text style={styles.retryButtonLabel}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      )}
      </PosCartBody>
        <PosCartFooter>
          <ScrollView
            contentContainerStyle={styles.footerSummaryContent}
            showsVerticalScrollIndicator={false}
            style={styles.footerSummaryScroll}
          >
            <View style={styles.summary}>
              <Text style={styles.summaryLabel}>Subtotal</Text>
              <Text style={styles.summaryRowAmount}>
                {displayCurrency(subtotal)}
              </Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryRowLabel}>Taxes</Text>
              <Text style={styles.summaryRowAmount}>
                {displayCurrency(
                  totals.total_taxes_and_charges ??
                    taxes.reduce((sum, tax) => sum + (tax.tax_amount || 0), 0),
                )}
              </Text>
            </View>
            <View style={styles.grandTotal}>
              <Text style={styles.grandTotalLabel}>{needsPricing ? "Estimated total" : "Grand total"}</Text>
              <Text style={styles.grandTotalAmount}>
                {displayCurrency(totals.rounded_total ?? totals.grand_total ?? subtotal)}
              </Text>
            </View>
          </ScrollView>
          <View style={styles.cartActions}>
            <View style={styles.secondaryActions} testID="cart-secondary-actions">
              {canHold ? (
                <Pressable
                  accessibilityRole="button"
                  android_ripple={{ color: palette.surfaceContainerHigh }}
                  accessibilityLabel="Hold cart"
                  disabled={isCartBusy || !items.length}
                  onPress={() => void holdCart()}
                  style={[
                    styles.holdButton,
                    (isCartBusy || !items.length) && styles.controlDisabled,
                  ]}
                >
                  <MaterialCommunityIcons
                    color={palette.onSurface}
                    name="pause"
                    size={18}
                  />
                  <Text style={styles.holdButtonLabel}>Hold</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                android_ripple={{ color: palette.errorSurface }}
                accessibilityLabel="Clear cart"
                disabled={isCartBusy || !items.length}
                onPress={() => {
                  if (clearing) return;
                  if (requireManagerPinForItemRemoval) setClearApproval(true);
                  else setClearConfirmationVisible(true);
                }}
                style={[styles.clearButton, (isCartBusy || !items.length) && styles.controlDisabled]}
              >
                <MaterialCommunityIcons
                  color={palette.error}
                  name="delete-outline"
                  size={18}
                  testID="clear-cart-icon"
                />
                <Text style={styles.clearButtonLabel}>Clear Cart</Text>
              </Pressable>
            </View>
            {showRequiredFields && missingCustomer ? (
              <Text accessibilityRole="alert" style={styles.checkoutRequirementError}>
                Select a customer above.
              </Text>
            ) : null}
            <Pressable
              accessibilityLabel={
                sourceInvoice ? "Continue checkout" : "Checkout"
              }
              accessibilityRole="button"
              android_ripple={{ color: palette.navSelected }}
              accessibilityHint={missingCustomer ? "Select a customer to continue" : undefined}
              disabled={!items.length || isCartBusy || Boolean(error) || needsPricing}
              onPress={proceedToCheckout}
              style={[
                styles.checkoutButton,
                (!items.length || isCartBusy || error || missingCustomer || needsPricing) &&
                  styles.checkoutButtonDisabled,
              ]}
            >
              <Text
                style={[
                  styles.checkoutButtonLabel,
                  (!items.length || isCartBusy || error || missingCustomer || needsPricing) && {
                    color: appearance === "dark" ? palette.surface : palette.onSurface,
                  },
                ]}
              >
                {sourceInvoice ? "Continue checkout" : "Checkout"}
              </Text>
            </Pressable>
          </View>
        </PosCartFooter>
      <PosPriceListPickerSheet
        defaultPriceList={defaultPriceList}
        isOffline={false}
        onDismiss={() => setPriceListPickerVisible(false)}
        onSelect={onSelectPriceList || (() => undefined)}
        options={priceListOptions}
        selectedPriceList={priceList}
        visible={priceListPickerVisible}
      />
      <PosUomPickerSheet
        isOffline={false}
        itemName={uomPickerItem?.item_name || ""}
        onDismiss={() => setUomPickerItem(null)}
        onSelect={(uom) => {
          if (uomPickerItem) onUpdateUom?.(getCartLineId(uomPickerItem), uom);
          setUomPickerItem(null);
        }}
        options={(uomPickerItem?.uoms || []).filter(
          (option, index, options) =>
            options.findIndex((candidate) => candidate.uom === option.uom) ===
            index,
        )}
        selectedUom={uomPickerItem?.uom}
        visible={Boolean(uomPickerItem)}
      />
      <ManagerPinApprovalDialog
        isOffline={false}
        clearingCart={clearApproval}
        onApproved={(token) => {
          if (clearApproval) {
            setClearApproval(false);
            void discard(token);
            return;
          }
          if (managerPinItem) onRemove(getCartLineId(managerPinItem));
          setManagerPinItem(null);
        }}
        onDismiss={() => { setClearApproval(false); setManagerPinItem(null); }}
        posProfile={posProfile}
        visible={clearApproval || Boolean(managerPinItem)}
      />
      <ClearCartConfirmationDialog
        isOffline={false}
        onConfirm={() => {
          void discard();
          setClearConfirmationVisible(false);
        }}
        onDismiss={() => setClearConfirmationVisible(false)}
        visible={clearConfirmationVisible}
      />
    </View>
  );
}

function createStyles(palette: AppPalette, compact = false) {
  return StyleSheet.create({
  batchHeading: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
  batchSection: {
    borderColor: palette.border,
    borderTopWidth: 1,
    overflow: "hidden",
  },
  batchSectionHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: spacing.sm,
  },
  batchSectionMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  batchSectionTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  browseButton: {
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  browseButtonLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  bundleBadge: {
    backgroundColor: palette.surfaceContainer,
    borderColor: palette.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: 10,
    overflow: "hidden",
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    textTransform: "uppercase",
  },
  bundleComponents: { gap: spacing.xs },
  bundleComponentsTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
    textTransform: "uppercase",
  },
  bundleComponentName: {
    color: palette.onSurface,
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
  },
  bundleComponentQuantity: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  bundleComponentRow: {
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
  },
  checkoutButton: {
    alignItems: "center",
    backgroundColor: palette.primary,
    borderRadius: radii.md,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  checkoutButtonDisabled: {
    backgroundColor: palette.disabled,
  },
  checkoutButtonLabel: {
    color: palette.onPrimary,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  checkoutRequirementError: {
    color: palette.error,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
  },
  clearButton: {
    alignItems: "center",
    borderColor: palette.border,
    borderWidth: 1,
    backgroundColor: palette.surface,
    borderRadius: radii.md,
    flex: 1,
    flexDirection: "row",
    gap: spacing.xs,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  clearButtonLabel: {
    color: palette.error,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  cartActions: { gap: spacing.xs, paddingTop: spacing.xs },
  footerSummaryContent: { gap: 4, paddingTop: spacing.xs },
  footerSummaryScroll: { flexShrink: 1 },
  secondaryActions: { flexDirection: "row", gap: spacing.xs },
  controlDisabled: { opacity: 0.5 },
  customerSelectorMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  requiredField: { gap: spacing.xs, zIndex: 2 },
  customerBorderLabel: { color: palette.onSurfaceMuted, fontFamily: typography.fontFamily.regular, fontSize: 12, lineHeight: 16 },
  requiredFieldLabel: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.semibold,
    fontSize: 12,
  },
  requiredStar: { color: palette.error },
  invalidField: { borderColor: palette.error },
  shippingAddressCombo: {
    gap: spacing.xs,
    zIndex: 1,
  },
  shippingAddressCompact: { marginTop: spacing.xs, gap: 0 },
  shippingAddressBorderLabel: {
    position: "absolute", top: -8, left: 12, zIndex: 2, maxWidth: "90%",
    paddingHorizontal: 4, backgroundColor: palette.surfaceContainer,
  },
  shippingAddressSelector: {
    alignItems: "center",
    backgroundColor: palette.surfaceContainer,
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  shippingAddressOptions: { gap: spacing.xs, padding: spacing.xs },
  shippingAddressOptionsList: {
    backgroundColor: palette.surfaceContainer,
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    elevation: 8,
    left: 0,
    marginTop: spacing.xs,
    maxHeight: 240,
    position: "absolute",
    right: 0,
    top: "100%",
    zIndex: 1,
  },
  shippingAddressSearchInput: {
    color: palette.onSurface,
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    paddingVertical: 0,
  },
  shippingAddressOption: {
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.xs,
    padding: spacing.md,
  },
  shippingAddressTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  description: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.body,
  },
  detailsPanel: {
    backgroundColor: palette.surfaceContainer,
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.sm,
  },
  emptyState: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 144,
    paddingVertical: spacing.md,
  },
  errorState: {
    alignItems: "center",
    backgroundColor: palette.surfaceContainer,
    borderColor: palette.error,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.sm,
  },
  errorText: {
    color: palette.error,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    textAlign: "center",
  },
  emptyText: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.body,
    textAlign: "center",
  },
  emptyTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  item: {
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderBottomWidth: 1,
    gap: 8,
    paddingVertical: 12,
  },
  itemCode: {
    lineHeight: 16,
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  itemContext: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  inlineUnit: {maxWidth:"100%",flexShrink:1,flexDirection:"row",alignItems:"center",minHeight:44,paddingHorizontal:spacing.xs,borderWidth:1,borderColor:palette.border,borderRadius:radii.md},
  itemFooter: {
    flexWrap:"wrap",
    alignItems: "center",
    flexDirection: "row",
    gap: compact ? spacing.xs : spacing.sm,
    justifyContent: "space-between",
  },
  itemHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
  },
  itemList: { gap: 0 },
  customerSection: { gap: spacing.sm, backgroundColor: palette.surface, zIndex: 2 },
  itemMain: { alignItems: "center", flex: 1, flexDirection: "row", gap: spacing.xs },
  itemMainText: { flex: 1, gap: 2 },
  itemNameRow: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  loyaltyCard: {
    alignItems: "center",
    backgroundColor: palette.surfaceContainer,
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.sm,
  },
  loyaltyContent: { flex: 1, gap: 2 },
  loyaltyLoading: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
    textAlign: "center",
  },
  loyaltyError: {
    color: palette.error,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
    marginTop: spacing.xs,
  },
  loyaltyMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  loyaltyTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  noteContent: {
    borderTopColor: palette.border,
    borderTopWidth: 1,
    gap: spacing.xs,
    padding: spacing.sm,
  },
  noteCount: {
    alignSelf: "flex-end",
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  noteEditor: {
    borderColor: palette.border,
    borderTopWidth: 1,
    overflow: "hidden",
  },
  noteHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: spacing.sm,
  },
  noteHeaderContent: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.xs },
  noteInput: {
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    color: palette.onSurface,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    minHeight: 84,
    padding: spacing.sm,
    textAlignVertical: "top",
  },
  noteLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  notePreview: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  priceListSelector: {
    alignItems: "center",
    backgroundColor: palette.surfaceContainer,
    borderColor: palette.border,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  priceListValue: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
    marginTop: 2,
  },
  pricingRule: {
    backgroundColor: palette.surfaceContainer,
    borderRadius: radii.sm,
    color: palette.primary,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.tiny,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  pricingApplyButton: {
    alignItems: "center",
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: radii.sm,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  pricingApplyLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  pricingAudit: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
    lineHeight: 16,
  },
  pricingEditor: {
    gap: spacing.sm,
  },
  pricingEditorMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  pricingEditorTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  pricingError: {
    color: palette.error,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  pricingField: { flex: 1, minWidth: 180, gap: spacing.xs },
  pricingFieldLabel: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.tiny,
  },
  pricingFields: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  pricingInput: {
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    color: palette.onSurface,
    flex: 1,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
    height: 36,
    includeFontPadding: false,
    paddingHorizontal: spacing.xs,
    paddingVertical: 0,
    textAlignVertical: "center",
  },
  pricingInputRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.xs,
  },
  itemActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  itemActionContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  pricingResetButton: {
    alignItems: "center",
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  pricingResetLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  itemName: {
    lineHeight: 20,
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  originalRate: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  lineTotal: { alignItems: "flex-end", marginLeft: "auto", maxWidth: "100%", flexShrink: 1, gap: 2 },
  lineTotalAmount: {
    lineHeight: 20,
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  lineTotalLabel: {
    lineHeight: 16,
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  quantityButton: {
    alignItems: "center",
    backgroundColor: palette.surface,
    height: 44,
    justifyContent: "center",
    width: compact ? 28 : 44,
  },
  quantityButtonDisabled: { opacity: 0.4 },
  quantityControl: {
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: radii.md,
    overflow: "hidden",
    alignItems: "center",
    flexDirection: "row",
    gap: 0,
  },
  retryButton: {
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  retryButtonLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  quantityInput: {
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    color: palette.onSurface,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
    height: 44,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
    lineHeight: typography.lineHeight.compact,
    minWidth: 40,
    paddingHorizontal: compact ? 4 : spacing.xs,
    paddingVertical: 0,
    textAlign: "center",
    textAlignVertical: "center",
  },
  removeButton: {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  stockHint: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  freeBadge: {
    backgroundColor: palette.primary,
    borderRadius: radii.pill,
    color: palette.onPrimary,
    fontFamily: typography.fontFamily.semibold,
    fontSize: 10,
    overflow: "hidden",
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    textTransform: "uppercase",
  },
  screen: { flex: 1 },
  serialSection: {
    borderColor: palette.border,
    borderTopWidth: 1,
    overflow: "hidden",
  },
  serialSectionHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: spacing.sm,
  },
  serialSectionMeta: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  serialSectionTitle: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.tiny,
  },
  summary: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    justifyContent: "space-between",
  },
  summaryLabel: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  summaryRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "space-between" },
  summaryRowAmount: {
    fontVariant: ["tabular-nums"],
    textAlign: "right",
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 0,
  },
  summaryRowLabel: {
    color: palette.onSurfaceMuted,
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  updatingText: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
    textAlign: "center",
  },
  uomLabel: {
    color: palette.onSurfaceMuted,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  uomSelector: {
    alignItems: "center",
    borderColor: palette.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: spacing.sm,
  },
  uomValue: {
    flexShrink: 1,
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: compact ? 13 : typography.size.small,
    marginTop: 2,
  },
  grandTotal: {
    flexWrap: "wrap",
    gap: spacing.xs,
    borderTopColor: palette.border,
    borderTopWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 4,
    alignItems: "baseline",
  },
  grandTotalAmount: {
    fontVariant: ["tabular-nums"],
    textAlign: "right",
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: 18,
    lineHeight: 24,
  },
  grandTotalLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: 14,
    lineHeight: 24,
  },
  holdButton: {
    alignItems: "center",
    borderColor: palette.border,
    borderWidth: 1,
    backgroundColor: palette.surface,
    borderRadius: radii.md,
    flex: 1,
    flexDirection: "row",
    gap: spacing.xs,
    justifyContent: "center",
    minHeight: 48,
    minWidth: 94,
    paddingHorizontal: spacing.sm,
  },
  holdButtonLabel: {
    color: palette.onSurface,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  });
}
