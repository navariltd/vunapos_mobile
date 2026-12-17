import { cataloguePrice, catalogueTaxLabel } from "@/features/pos/cataloguePrice";
const item = { item_code: "ITEM", item_name: "Item", rate: 100 };
it.each([
  [undefined, 100],
  [{ tax_rate: 16, gross_rate: 116 }, 116],
  [{ tax_rate: 16, gross_rate: 100, inclusive: true }, 100],
  [{ tax_rate: 0, gross_rate: 100 }, 100],
  [{ tax_rate: 16 }, 100],
  [{ tax_rate: 16, gross_rate: Number.NaN }, 100],
  [{ tax_rate: 16, gross_rate: 0 }, 0],
])("uses authoritative tax data %j without recalculating it", (item_tax, expected) => {
  expect(cataloguePrice({ ...item, item_tax })).toBe(expected);
});
it("labels mixed taxes consistently", () => {
  expect(catalogueTaxLabel({ ...item, item_tax: { tax_rate: 18, inclusive_tax_rate: 16, exclusive_tax_rate: 2 } })).toBe("Mixed tax · 18%");
});
