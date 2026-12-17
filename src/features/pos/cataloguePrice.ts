import type { PosCatalogueItem } from "./types";

/** Display the server's gross price; never calculate tax in the catalogue. */
export function cataloguePrice(item: PosCatalogueItem): number {
  const tax = item.item_tax;
  return tax?.tax_rate && tax.gross_rate != null && Number.isFinite(tax.gross_rate)
    ? tax.gross_rate : Number(item.rate || 0);
}

export function catalogueOriginalPrice(item: PosCatalogueItem): number {
  const rate = Number(item.rate || 0);
  const original = Number(item.price_list_rate ?? item.rate ?? 0);
  return rate > 0 ? cataloguePrice(item) * (original / rate) : original;
}

export function catalogueTaxLabel(item: PosCatalogueItem): string {
  const tax = item.item_tax;
  if (!tax) return "Tax at checkout";
  if (Number(tax.inclusive_tax_rate) > 0 && Number(tax.exclusive_tax_rate) > 0)
    return `Mixed tax · ${tax.tax_rate}%`;
  const rate = tax.tax_rate ?? (tax.inclusive ? tax.inclusive_tax_rate : tax.exclusive_tax_rate);
  return rate == null ? "Tax at checkout" : `${tax.inclusive ? "Incl." : "Excl."} · ${rate}%`;
}
