jest.mock("@/services/frappeClient", () => ({
  postVunaMethod: jest.fn(),
}));

const mockPatch = jest.fn();
const mockRecover = jest.fn();
jest.mock("@/services/posCacheInvalidation", () => ({
  patchCachedCatalogueItems: (...args: unknown[]) => mockPatch(...args),
  markWorkspaceForStockRecovery: (...args: unknown[]) => mockRecover(...args),
}));

import { postVunaMethod } from "@/services/frappeClient";
import { refreshSoldItemStock } from "@/services/posInventoryRefresh";

const mockGet = jest.mocked(postVunaMethod);
const cartItem = (item_code: string, qty: number) =>
  ({
    allow_negative_stock: false,
    available_qty: 10,
    is_stock_item: true,
    item_code,
    item_name: item_code,
    qty,
    rate: 12,
  }) as never;

describe("refreshSoldItemStock", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPatch.mockResolvedValue(undefined);
  });

  it("deduplicates item codes and patches only the affected catalogue rows", async () => {
    mockGet.mockResolvedValue({
      "ITEM-A": 7, "ITEM-B": 0,
    });

    await refreshSoldItemStock({
      companyUrl: "https://vuna.example.com",
      items: [
        cartItem("ITEM-A", 1),
        cartItem("ITEM-A", 2),
        { item_code: "ITEM-B" },
      ],
      posProfile: "POS-1",
      sessionId: "sid-1",
    });

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.item.get_stock_balances",
      {
        item_codes: '["ITEM-A","ITEM-B"]',
        pos_profile: "POS-1",
      },
    );
    expect(mockPatch).toHaveBeenCalledWith({
      posProfile: "POS-1",
      companyUrl: "https://vuna.example.com",
      sessionId: "sid-1",
      patches: [
        {
          actual_qty: 7,
          item_code: "ITEM-A",
        },
        { item_code: "ITEM-B", actual_qty: 0 },
      ],
    });
  });

  it("never treats an omitted balance as zero or publishes a partial repair", async () => {
    mockGet.mockResolvedValue({ Milk: 0 });
    await refreshSoldItemStock({
      companyUrl: "https://vuna.example.com", sessionId: "sid-1", posProfile: "POS-1",
      items: [{ item_code: "Latte", bundle_items: [{ item_code: "Milk" }] }],
    });
    expect(mockGet).toHaveBeenCalledWith("https://vuna.example.com", "sid-1",
      "vunapos.api.item.get_stock_balances", { pos_profile: "POS-1", item_codes: '["Latte","Milk"]' });
    expect(mockPatch).not.toHaveBeenCalled();
    expect(mockRecover).toHaveBeenCalledWith("https://vuna.example.com", "sid-1");
  });

  it("keeps a committed sale successful when one item refresh fails", async () => {
    mockGet.mockRejectedValue(new Error("temporary outage"));

    await expect(
      refreshSoldItemStock({
        companyUrl: "https://vuna.example.com",
        items: [cartItem("ITEM-A", 1)],
        posProfile: "POS-1",
        sessionId: "sid-1",
      }),
    ).resolves.toBeUndefined();

    expect(mockPatch).not.toHaveBeenCalled();
    expect(mockRecover).toHaveBeenCalledWith("https://vuna.example.com", "sid-1");
  });
});
