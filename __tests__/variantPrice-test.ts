import { formatVariantPrice } from "@/features/pos/variantPrice";

const template = { item_code: "Template", item_name: "Template", has_variants: true, rate: 0 };
it("does not invent prices when range data is unavailable", () => {
  expect(formatVariantPrice(template, "KES")).toBe("Price unavailable");
});
it("shows one price for equally priced variants, including genuine zero", () => {
  expect(formatVariantPrice({ ...template, variant_price_range: { min: 0, max: 0 } }, "KES")).toBe("KES\u00a00.00");
});
it("uses the configured precision and only one currency label", () => {
  expect(formatVariantPrice({ ...template, variant_price_range: { min: 156.123, max: 320.456 } }, "KES", 3)).toBe("KES\u00a0156.123 – 320.456");
});
