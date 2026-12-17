import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { memo } from "react";
import { Text } from "react-native-paper";

import { formatPosCurrency } from "@/features/pos/currency";
import { formatVariantPrice } from "@/features/pos/variantPrice";
import { cataloguePrice, catalogueTaxLabel } from "../cataloguePrice";
import { AvailabilityBadge, CatalogueOffer } from "./CatalogueLabels";
import { PosCatalogueItem } from "@/features/pos/types";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

type PosItemCardProps = {
  currency: string;
  hidePricing?: boolean;
  /** Menu availability is validated by the kitchen, not retail stock. */
  menuPresentation?: { disabled: boolean; hint: string; detail: import("react").ReactNode };
  currencyPrecision?: number;
  imageUrl?: string | null;
  ignoreStock?: boolean;
  isAdding?: boolean;
  showAddProgress?: boolean;
  isOffline?: boolean;
  item: PosCatalogueItem;
  onAdd: (item: PosCatalogueItem) => void;
};



export const PosItemCard = memo(function PosItemCard({
  currency,
  hidePricing = false,
  currencyPrecision = 2,
  menuPresentation,
  imageUrl,
  ignoreStock = false,
  isAdding = false,
  showAddProgress = false,
  isOffline = false,
  item,
  onAdd,
}: PosItemCardProps) {
  const palette = useSellingPalette();
  const compact = useWindowDimensions().width < 600;
  const outOfStock =
    Boolean(item.is_stock_item) &&
    !item.has_variants &&
    !item.is_product_bundle &&
    !item.allow_negative_stock &&
    Number(item.actual_qty || 0) <= 0;
  const stockBlocked = menuPresentation ? menuPresentation.disabled : outOfStock && !ignoreStock;

  return (
    <Pressable
      accessible={false}
      disabled={stockBlocked || isAdding}
      onPress={() => onAdd(item)}
      style={[
        styles.card,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      <View
        accessibilityHint={menuPresentation?.hint ?? (hidePricing ? "Adds this item to the selection" :
          stockBlocked
            ? "This item is out of stock"
            : outOfStock
              ? "Out of stock; adds this item to the Sales Order"
            : "Adds this item to the cart"
        )}
        accessibilityLabel={item.item_name}
        style={[
          styles.previewArea,
          compact && styles.compactPreview,
          { backgroundColor: palette.surfaceContainer },
        ]}
      >
        {imageUrl ? (
          <Image
            accessibilityLabel={`${item.item_name} image`}
            resizeMode="cover"
            source={{ uri: imageUrl }}
            style={styles.previewImage}
            testID={`Item image ${item.item_code}`}
          />
        ) : null}
      </View>
      <View pointerEvents="box-none" style={{position:"absolute",left:6,top:6,right:6}}><AvailabilityBadge item={item}/></View>
      {item.is_product_bundle ? (
        <View
          pointerEvents="none"
          style={[
            styles.bundleBadge,
            compact && styles.compactBundleBadge,
            { backgroundColor: palette.surfaceContainerHigh },
          ]}
        >
          <Text style={[styles.bundleBadgeText, { color: palette.onSurface }]}>
            Bundle
          </Text>
        </View>
      ) : null}

      <View style={styles.details}>
        <Text
          numberOfLines={2}
          style={[styles.itemName, compact && styles.compactName, { color: palette.onSurface }]}
        >
          {item.item_name}
        </Text>
        <Text
          numberOfLines={1}
          style={[styles.itemCode, { color: palette.onSurfaceMuted }]}
        >
          {item.item_code}
        </Text>
            {!hidePricing && !item.has_variants && <Text style={[styles.taxLabel, { color: palette.onSurfaceMuted }]}>
              {catalogueTaxLabel(item)}
            </Text>}
        <View style={styles.purchaseRow}>
          {!hidePricing && <View style={styles.priceArea}>
            <Text
              numberOfLines={item.has_variants ? undefined : 1}
              adjustsFontSizeToFit={!item.has_variants}
              style={[styles.price, compact && styles.compactPrice, { color: palette.onSurface }]}
            >
              {item.has_variants ? formatVariantPrice(item, currency, currencyPrecision) : formatPosCurrency(
                cataloguePrice(item),
                currency,
                currencyPrecision,
              )}
            </Text>
          </View>}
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
            accessibilityRole="button"
            disabled={stockBlocked || isAdding}
            onPress={(event) => {
              event?.stopPropagation();
              onAdd(item);
            }}
            style={[
              styles.addButton,
              hidePricing && { marginLeft: "auto" },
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
                size={18}
              />
            )}
          </Pressable>
        </View>
        {!hidePricing && !item.has_variants && <CatalogueOffer item={item} currency={currency} precision={currencyPrecision}/>}
        {menuPresentation?.detail}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  addButton: {
    alignItems: "center",
    borderRadius: radii.md,
    height: 44,
    justifyContent: "center",
    width: 44,
    flexShrink: 0,
  },
  bundleBadge: {
    borderRadius: radii.sm,
    right: 0,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    position: "absolute",
    top: 64,
  },
  bundleBadgeText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 10,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  card: {
    borderRadius: radii.md,
    borderWidth: 1,
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
  },
  details: {
    flex: 1,
    gap: 4,
    padding: spacing.sm,
  },
  compactPreview: {
    height: 96,
  },
  compactBundleBadge: {
    top: 40,
  },
  itemCode: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
  itemName: {
    minHeight: 2 * typography.lineHeight.compact,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
    lineHeight: typography.lineHeight.compact,
  },
  compactName: {
    fontSize: typography.size.small,
    lineHeight: 17,
    minHeight: 34,
  },
  compactPrice: {
    fontSize: typography.size.small,
    lineHeight: 17,
  },
  previewArea: {
    alignItems: "center",
    height: 128,
    justifyContent: "center",
  },
  previewImage: {
    height: "100%",
    width: "100%",
  },

  price: {
    fontVariant: ["tabular-nums"],
    fontFamily: typography.fontFamily.semibold,
    fontSize: 15,
    lineHeight: 18,
  },
  priceArea: {
    flex: 1,
    minWidth: 0,
  },
  purchaseRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.xs,
    marginTop: "auto",
  },
  quantity: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.tiny,
  },
  quantityRow: { alignItems: "center", flexDirection: "row", gap: 3 },
  taxLabel: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.tiny,
  },
});
