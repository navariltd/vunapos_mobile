import {
  formatAvailableStock,
  formatStockBalanceDetails,
} from "@/features/pos/stockBalance";

describe("stock balance formatting", () => {
  it("shows the selected sales UOM concisely and retains both units in details", () => {
    const item = {
      actual_qty: 48,
      conversion_factor: 24,
      stock_uom: "Pcs",
      uom: "Carton",
    };

    expect(formatAvailableStock(item)).toBe("2 Carton");
    expect(formatStockBalanceDetails(item)).toBe(
      "Stock balance: 48 Pcs (2 Carton)",
    );
  });

  it("shortens large balances only in the badge, after converting to the selling unit", () => {
    const item = { actual_qty: 246900, conversion_factor: 10, stock_uom: "Pcs", uom: "Cartons" };
    expect(formatAvailableStock(item, true)).toBe("24.7K Cartons");
    expect(formatStockBalanceDetails(item)).toBe("Stock balance: 246,900 Pcs (24,690 Cartons)");
  });

  it("keeps the stock UOM when there is no selling-unit conversion", () => {
    expect(
      formatAvailableStock({ actual_qty: 3.125, stock_uom: "Kg", uom: "Kg" }),
    ).toBe("3.125 Kg");
  });
});
