import { Text } from "react-native-paper";
import { PosItemCard } from "@/features/pos/components/PosItemCard";
import { PosItemListRow } from "@/features/pos/components/PosItemListRow";


import type { MenuItemDTO } from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";

type MenuItemCardProps = {
  item: MenuItemDTO;
  list: boolean;
  imageUrl: string | null;
  currency: string;
  precision: number;
  /** How many are already on the order (sent and waiting). */
  quantity: number;
  /** Has modifier groups: tapping opens the picker. */
  customizable: boolean;
  pendingQuantity: number;
  disabled: boolean;
  onPress: () => void;
};

/** One menu item: tap to add. Offers show the list price crossed out. */
export function MenuItemCard({
  item,
  imageUrl,
  list,
  currency,
  precision,
  quantity,
  customizable,
  pendingQuantity,
  disabled,
  onPress,
}: MenuItemCardProps) {
  const { palette } = useAppearance();
  const paused = Boolean(item.ordering_paused);
  const variants = Boolean(item.has_variants);
  const blocked = disabled || paused;
  const note = paused
    ? item.availability_reason || "Not available now"
    : !variants && customizable
        ? "Customisable"
        : null;

  const Tile = list ? PosItemListRow : PosItemCard;
  return <Tile
    currency={currency}
    currencyPrecision={precision}
    imageUrl={imageUrl}
    item={item}
    onAdd={onPress}
    menuPresentation={{
      disabled: blocked,
      hint: note || (variants ? "Choose options" : "Adds this item to the order"),
      detail: <>
        {note && <Text variant="labelSmall" style={{ color: paused ? palette.error : palette.onSurfaceMuted }}>{note}</Text>}
        {quantity > 0 && <Text variant="labelSmall">{quantity} on order</Text>}
        {pendingQuantity > 0 && <Text variant="labelSmall">Checking +{pendingQuantity}</Text>}
      </>,
    }}
  />;
}
