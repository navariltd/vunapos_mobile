import { formatPosCurrency } from "./currency";
import type { PosCatalogueItem } from "./types";

export function formatVariantPrice(item: PosCatalogueItem, currency: string, precision?: number) {
  const range = item.variant_price_range;
  if (!range) return "Price unavailable";
  const minimum = formatPosCurrency(range.min, currency, precision);
  const maximum = formatPosCurrency(range.max, currency, precision).replace(currency, "").trim();
  return range.min === range.max ? minimum : `${minimum} – ${maximum}`;
}
