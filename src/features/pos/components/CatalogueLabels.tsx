import { View } from "react-native";
import { Text } from "react-native-paper";
import { useSellingPalette } from "@/theme/useSellingPalette";
import type { PosCatalogueItem } from "../types";
import { formatAvailableStock } from "../stockBalance";
import { formatPosCurrency } from "../currency";
import { catalogueOriginalPrice } from "../cataloguePrice";
import { PosStockBalanceInfo } from "./PosStockBalanceInfo";

export function AvailabilityBadge({item}:{item:PosCatalogueItem}) {
  const palette = useSellingPalette();
  const tracked=!item.has_variants && (item.is_product_bundle || item.is_stock_item) && item.actual_qty != null;
  if (!tracked && !item.is_qsr && !item.ordering_paused) return null;
  const out=item.ordering_paused || (item.is_qsr ? item.recipe_available===false : tracked && Number(item.actual_qty)<=0);
  const unknown=item.is_qsr && item.recipe_available==null;
  return <View style={{alignSelf:"flex-start",maxWidth:"100%",flexDirection:"row",alignItems:"center",gap:4,paddingHorizontal:8,paddingVertical:3,borderRadius:8,borderWidth:1,borderColor:palette.border,backgroundColor:palette.surface}}>
    <View style={{height:8,width:8,borderRadius:4,backgroundColor:out?palette.error:unknown?palette.onSurfaceMuted:palette.success}}/>
    <Text numberOfLines={1} variant="labelMedium" accessibilityLabel={item.is_qsr ? out?"QSR unavailable":unknown?"Recipe availability not confirmed":"QSR ingredients available":undefined}
      style={{flexShrink:1,fontVariant:["tabular-nums"],color:palette.onSurface}}>{out?"Out":item.is_qsr?"QSR":formatAvailableStock(item, true)}</Text>
    {!item.is_qsr && tracked && !item.stock_info_disabled ? <PosStockBalanceInfo item={item}/> : null}
  </View>;
}

export function CatalogueOffer({item,currency,precision}:{item:PosCatalogueItem;currency:string;precision:number}) {
  const palette = useSellingPalette();
  if (item.pricing_rule?.kind==="product") return <Text variant="labelSmall">Free item offer</Text>;
  if (item.price_list_rate==null || item.rate==null || item.price_list_rate<=item.rate) return null;
  return <Text variant="labelSmall" style={{color:palette.onSurfaceMuted,textDecorationLine:"line-through"}}>{formatPosCurrency(catalogueOriginalPrice(item),currency,precision)}</Text>;
}
