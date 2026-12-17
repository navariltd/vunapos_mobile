import { MaterialCommunityIcons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { memo } from "react";
import { Text } from "react-native-paper";

import { formatPosCurrency } from "@/features/pos/currency";
import { AvailabilityBadge, CatalogueOffer } from "./CatalogueLabels";
import { PosStockBalanceInfo } from "@/features/pos/components/PosStockBalanceInfo";
import { formatAvailableStock } from "@/features/pos/stockBalance";
import { PosCatalogueItem } from "@/features/pos/types";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

type PosItemListRowProps = {
  currency: string;
  hidePricing?: boolean;
  /** Menu availability is validated by the kitchen, not retail stock. */
  menuPresentation?: { disabled: boolean; hint: string; detail: import("react").ReactNode };
  currencyPrecision?: number;
  ignoreStock?: boolean;
  isAdding?: boolean;
  showAddProgress?: boolean;
  isOffline?: boolean;
  item: PosCatalogueItem;
  onAdd: (item: PosCatalogueItem) => void;
};

function taxLabel(item: PosCatalogueItem) {
  const rate = item.item_tax?.inclusive
    ? item.item_tax.inclusive_tax_rate
    : item.item_tax?.exclusive_tax_rate;
  if (rate !== undefined && rate !== null)
    return `${item.item_tax?.inclusive ? "Incl." : "Excl."} · ${rate}%`;
  return "Tax at checkout";
}

/** Compact profile-controlled catalogue presentation that retains full add context. */
export const PosItemListRow = memo(function PosItemListRow({
  currency,
  hidePricing = false,
  currencyPrecision = 2,
  menuPresentation,
  ignoreStock = false,
  isAdding = false,
  showAddProgress = false,
  isOffline = false,
  item,
  onAdd,
}: PosItemListRowProps) {
  const palette = useSellingPalette();
  const outOfStock =
    Boolean(item.is_stock_item) &&
    !item.has_variants &&
    !item.is_product_bundle &&
    !item.allow_negative_stock &&
    Number(item.actual_qty || 0) <= 0;
  const stockBlocked = menuPresentation ? menuPresentation.disabled : outOfStock && !ignoreStock;

  return (
    <Pressable
      accessibilityHint={menuPresentation?.hint ?? (hidePricing ? "Adds this item to the selection" :
        stockBlocked
          ? "This item is out of stock"
          : outOfStock
            ? "Out of stock; adds this item to the Sales Order"
          : isAdding
            ? "This item is being added to the cart"
            : "Adds this item to the cart"
      )}
      accessibilityLabel={
        isAdding ? `Adding ${item.item_name}` : `Add ${item.item_name}`
      }
      disabled={stockBlocked || isAdding}
      onPress={() => onAdd(item)}
      style={[
        styles.row,
        {
          backgroundColor: palette.surface,
          borderColor: palette.borderSubtle,
          opacity: stockBlocked ? 0.72 : 1,
        },
      ]}
    >
      <View style={styles.details}>
        <Text
          style={[styles.name, { color: palette.onSurface }]}
        >
          {item.item_name}
        </Text>
        {item.is_product_bundle ? (
          <Text
            style={[
              styles.bundleBadge,
              {
                backgroundColor: palette.surfaceContainerHigh,
                color: palette.onSurface,
              },
            ]}
          >
            Bundle
          </Text>
        ) : null}
        <Text
          numberOfLines={1}
          style={[styles.meta, { color: palette.onSurfaceMuted }]}
        >
          {item.item_code}
          {item.stock_uom ? ` · ${item.stock_uom}` : ""}
        </Text>
        {!hidePricing && <Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>
          {taxLabel(item)}
        </Text>}
      </View>
      <View style={styles.priceArea}>
        {!hidePricing && <Text style={[styles.price, { color: palette.onSurface }]}>
          {formatPosCurrency(
            Number(item.rate || 0),
            currency,
            currencyPrecision,
          )}
        </Text>}
        {!hidePricing && <CatalogueOffer item={item} currency={currency} precision={currencyPrecision}/>}
        {menuPresentation ? <><AvailabilityBadge item={item}/>{menuPresentation.detail}</> : (<View style={styles.quantityRow}>
          <Text numberOfLines={1}
            style={[
              styles.quantity,
              { color: outOfStock ? palette.error : palette.onSurfaceMuted },
            ]}
          >
            {outOfStock
              ? "Out of stock"
              : item.is_stock_item
                ? formatAvailableStock(item, true)
                : "Non-stock item"}
          </Text>
          {!item.stock_info_disabled && item.actual_qty !== undefined && item.actual_qty !== null ? (
            <PosStockBalanceInfo item={item} />
          ) : null}
        </View>)}
      </View>
      <View
        style={[
          styles.addButton,
          {
            backgroundColor:
              stockBlocked
                ? palette.disabled
                : palette.navSelected,
          },
        ]}
      >
        {isAdding || showAddProgress ? (
          <ActivityIndicator testID={`Adding indicator ${item.item_code}`} color={palette.onSurface} size="small" />
        ) : (
          <MaterialCommunityIcons
            color={stockBlocked ? palette.onSurfaceMuted : palette.primary}
            name="plus"
            size={19}
          />
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  addButton: {
    alignItems: "center",
    borderRadius: radii.md,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  bundleBadge: {
    alignSelf: "flex-start",
    borderRadius: radii.pill,
    fontFamily: typography.fontFamily.semibold,
    fontSize: 10,
    letterSpacing: 0.4,
    marginTop: 2,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    textTransform: "uppercase",
  },
  details: { flex: 1, gap: 2, minWidth: 0 },
  meta: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  name: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  price: {
    fontVariant: ["tabular-nums"],
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  priceArea: { alignItems: "flex-end", gap: 2, minWidth: 84, maxWidth: "42%" },
  quantity: {
    flexShrink: 1,
    fontVariant: ["tabular-nums"],
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.tiny,
  },
  quantityRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 3,
    justifyContent: "flex-end",
  },
  row: {
    alignItems: "center",
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    minHeight: 72,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
});
