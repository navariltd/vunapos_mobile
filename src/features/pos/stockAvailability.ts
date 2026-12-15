/** Quantities are in stock UOM, never a sum of cartons and pieces. */
export function stockShortage(name: string, required: number, available: number | null | undefined, uom?: string | null) {
  if (!Number.isFinite(required) || available == null || !Number.isFinite(available) || required <= available + 0.000001) return null;
  const format = (qty: number) => qty.toLocaleString(undefined, { maximumFractionDigits: 6 });
  return `Only ${format(Math.max(0, available))} ${uom || "stock units"} available for ${name}. The cart would need ${format(required)}.`;
}
