import {
  act,
  cleanup,
  renderHook,
  waitFor,
} from "@testing-library/react-native";

jest.mock("@/features/auth/AppSessionProvider", () => ({
  useAppSession: jest.fn(),
}));

const mockUseNetworkStatus = jest.fn();
const mockPosCacheRead = jest.fn();
const mockPosCacheWrite = jest.fn();
const mockPreviewVunaMethod = jest.fn();
const mockOtherPostVunaMethod = jest.fn();

jest.mock("@/services/NetworkStatusProvider", () => ({
  useNetworkStatus: () => mockUseNetworkStatus(),
}));

jest.mock("@/services/frappeClient", () => ({
  FrappeClientError: class FrappeClientError extends Error {},
  getVunaMethod: jest.fn(),
  postVunaMethod: jest.fn((...args: unknown[]) =>
    args[2] === "vunapos.api.sales.preview_invoice"
      ? mockPreviewVunaMethod(...args)
      : mockOtherPostVunaMethod(...args)),
}));

const mockInvalidateHeldInvoiceCache = jest.fn();
jest.mock("@/services/posCacheInvalidation", () => ({
  invalidateHeldInvoiceCache: (...args: unknown[]) =>
    mockInvalidateHeldInvoiceCache(...args),
}));

jest.mock("@/services/posCache", () => ({
  posCache: {
    clearResource: jest.fn(),
    read: (...args: unknown[]) => mockPosCacheRead(...args),
    write: (...args: unknown[]) => mockPosCacheWrite(...args),
  },
}));

import { useAppSession } from "@/features/auth/AppSessionProvider";
import { usePosCart } from "@/features/pos/hooks/usePosCart";
import { getCartLineId } from "@/features/pos/cartLineIdentity";
import { PosSaleCustomer } from "@/features/pos/types";
import { getVunaMethod } from "@/services/frappeClient";

const mockGetVunaMethod = jest.mocked(getVunaMethod);
const mockPostVunaMethod = mockOtherPostVunaMethod;
const mockUseAppSession = jest.mocked(useAppSession);
const invalidateSession = jest.fn();
const item = {
  actual_qty: 5,
  is_stock_item: true,
  item_code: "ITEM-001",
  item_name: "Stock item",
  rate: 125,
  stock_uom: "Nos",
};

describe("usePosCart", () => {
  it("duplicates clean rows and edits only the chosen copy through preview, UOM and removal", async () => {
    mockPreviewVunaMethod.mockImplementation(async (_site, _sid, _method, params) => {
      const rows = JSON.parse(params.items).map((row: Record<string, unknown>) => ({
        ...row, item_name: "Stock item", is_stock_item: true, actual_qty: 100, stock_uom: "Nos",
        conversion_factor: row.uom === "Box" ? 10 : 1,
        rate: row.uom === "Box" ? 1000 : 125, price_list_rate: row.uom === "Box" ? 1000 : 125,
        uoms: [{ uom: "Nos", conversion_factor: 1 }, { uom: "Box", conversion_factor: 10 }],
      }));
      return { items: rows, taxes: [], totals: { grand_total: 1000 } };
    });
    const hook = await renderHook(() => usePosCart({ customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001", newItemPosition: "Bottom" }));
    await act(async () => { await hook.result.current.add({ ...item, actual_qty: 100 }); });
    const originalId = getCartLineId(hook.result.current.items[0]);
    await act(async () => { await hook.result.current.updateItemNote(originalId, "Original note"); });
    await act(async () => { await hook.result.current.updateBatchAllocations(originalId, [{ batch_no: "A", qty: 1 }]); });
    await act(async () => { await hook.result.current.duplicateItem(originalId); });
    const copy = hook.result.current.items[1];
    const copyId = getCartLineId(copy);
    expect(copyId).not.toBe(originalId);
    expect(copy.qty).toBe(1);
    expect(copy.item_note).toBeUndefined();
    expect(copy.batch_allocations).toBeUndefined();
    expect(copy.pricing_override).toBeUndefined();
    expect(hook.result.current.items[0].item_note).toBe("Original note");
    await act(async () => { await hook.result.current.updateQuantity(copyId, 3); });
    expect(hook.result.current.items.map(row => row.qty)).toEqual([1, 3]);
    await act(async () => { await hook.result.current.updateUom(copyId, "Box"); });
    expect(hook.result.current.items.map(row => row.uom)).toEqual(["Nos", "Box"]);
    expect(getCartLineId(hook.result.current.items[1])).toBe(copyId);
    await act(async () => { await hook.result.current.updateItemNote(copyId, "Copy note"); });
    expect(hook.result.current.items.map(row => row.item_note)).toEqual(["Original note", "Copy note"]);
    await act(async () => { await hook.result.current.updatePricing(copyId, { type: "discount_percentage", value: 10 }); });
    expect(hook.result.current.items[0].pricing_override).toBeUndefined();
    expect(hook.result.current.items[1].pricing_override?.value).toBe(10);
    await act(async () => { await hook.result.current.updateUom(copyId, "Nos"); });
    await act(async () => { await hook.result.current.add({ ...item, actual_qty: 100 }); });
    expect(hook.result.current.items.map(row => row.qty)).toEqual([2, 3]);
    await act(async () => { await hook.result.current.remove(copyId); });
    expect(hook.result.current.items).toHaveLength(1);
    expect(getCartLineId(hook.result.current.items[0])).toBe(originalId);
  });

  it("checks aggregate stock before duplicating or increasing a duplicate", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    const hook = await renderHook(() => usePosCart({ customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001", newItemPosition: "Bottom" }));
    await act(async () => { await hook.result.current.add({ ...item, actual_qty: 2 }); });
    const id = getCartLineId(hook.result.current.items[0]);
    await act(async () => { await hook.result.current.duplicateItem(id); });
    expect(hook.result.current.items).toHaveLength(2);
    let warning: string | undefined;
    await act(async () => { warning = await hook.result.current.duplicateItem(id); });
    expect(warning).toContain("available");
    await act(async () => { warning = await hook.result.current.updateQuantity(getCartLineId(hook.result.current.items[1]), 2); });
    expect(warning).toContain("available");
    expect(hook.result.current.items.map(row => row.qty)).toEqual([1, 1]);
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
  });

  it("assigns independent identities when a held invoice contains repeated item codes", async () => {
    const rows = [1, 3].map(qty => ({ ...item, qty, uom: "Nos", actual_qty: 100 }));
    mockPostVunaMethod.mockResolvedValueOnce({ doctype: "Sales Invoice", name: "INV-1", items: rows, taxes: [], totals: {} });
    const hook = await renderHook(() => usePosCart({ customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001" }));
    await act(async () => { await hook.result.current.restoreHeldInvoice({ doctype: "Sales Invoice", name: "INV-1" }); });
    expect(hook.result.current.items).toHaveLength(2);
    expect(new Set(hook.result.current.items.map(getCartLineId)).size).toBe(2);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPosCacheRead.mockResolvedValue(null);
    mockInvalidateHeldInvoiceCache.mockResolvedValue(undefined);
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "online" });
    mockUseAppSession.mockReturnValue({
      companyUrl: "https://vuna.example.com",
      invalidateSession,
      sessionId: "sid-1",
    } as unknown as ReturnType<typeof useAppSession>);
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItems = String(params?.items ?? "");
        const isQuantityThree = cartItems.includes('"qty":3');
        return {
          items: [
            {
              actual_qty: 4,
              allow_negative_stock: false,
              amount: isQuantityThree ? 375 : 125,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: isQuantityThree ? 3 : 1,
              rate: 125,
              uom: "Nos",
            },
          ],
          taxes: [
            { description: "VAT", tax_amount: isQuantityThree ? 60 : 20 },
          ],
          totals: {
            grand_total: isQuantityThree ? 435 : 145,
            net_total: isQuantityThree ? 375 : 125,
          },
        };
      },
    );
  });

  afterEach(async () => {
    await cleanup();
  });

  it("rejects excess units across selling UOMs before changing the local cart", async () => {
    const { result } = await renderHook(() => usePosCart({ customer: null, posProfile: "POS-001" }));
    await act(async () => {
      await result.current.add({ ...item, uom: "Pack", conversion_factor: 5 });
      await expect(result.current.add(item)).rejects.toThrow("Only 5 Nos");
    });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]).toMatchObject({ qty: 1, uom: "Pack" });
    expect(result.current.error).toBeNull();
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
  });

  it("keeps the priced cart usable when the server refuses a stale stock balance", async () => {
    const { result } = await renderHook(() => usePosCart({
      customer: { customer: "CUST-001", customerName: "Test" }, posProfile: "POS-001",
    }));
    await act(async () => { await result.current.add(item); });
    const previous = result.current.items;
    mockPreviewVunaMethod.mockRejectedValueOnce(new Error("Insufficient stock for ITEM-001."));
    await act(async () => {
      await expect(result.current.add(item)).rejects.toThrow("Insufficient stock");
    });
    expect(result.current.items).toEqual(previous);
    expect(result.current.error).toBeNull();
    expect(result.current.needsPricing).toBeFalsy();
  });

  it("adds catalogue items through Frappe and uses its calculated item and total values", async () => {
    const hook = await renderHook(() =>
      usePosCart({
        verificationKey: "OPEN-1",
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });

    expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      {
        customer: "CUST-001",
        items: '[{"item_code":"ITEM-001","qty":1,"uom":"Nos"}]',
        pos_profile: "POS-001",
      },
    );
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({
        amount: 125,
        available_qty: 4,
        item_code: "ITEM-001",
        qty: 1,
      }),
    ]);
    expect(hook.result.current.subtotal).toBe(125);
    expect(hook.result.current.confirmedPreview?.response.totals.grand_total).toBe(145);
    expect(hook.result.current.taxes).toEqual([
      { description: "VAT", tax_amount: 20 },
    ]);
  });

  it("sends a large restored cart preview in a POST body, not a GET URL", async () => {
    const customer = { customer: "CUST-001", customerName: "Example customer" };
    const items = Array.from({ length: 25 }, (_, index) => ({
      ...item,
      item_code: `ITEM-${String(index).padStart(3, "0")}-${"X".repeat(130)}`,
      qty: 1,
      uom: "Nos",
    }));
    mockPosCacheRead.mockResolvedValueOnce({
      data: {
        customer,
        data: { items, taxes: [], totals: { grand_total: 3125, net_total: 3125 } },
        sourceInvoice: null,
      },
      expiresAt: Date.now() + 60_000,
      fetchedAt: Date.now(),
      isStale: false,
    });
    mockPreviewVunaMethod.mockImplementation(async (_url, _sid, _method, params) => ({
      items: JSON.parse(String(params.items)),
      taxes: [],
      totals: { grand_total: 3125, net_total: 3125 },
    }));

    const hook = await renderHook(() => usePosCart({
      customer, posProfile: "POS-001",
      profileCompany: "Company A", profileWarehouse: "Warehouse A",
    }));
    await waitFor(() => expect(hook.result.current.items).toHaveLength(25));
    await act(async () => { await hook.result.current.retry(); });

    const preview = mockPreviewVunaMethod.mock.calls.find((call) =>
      call[2] === "vunapos.api.sales.preview_invoice");
    expect(preview).toBeDefined();
    expect(String(preview?.[3]?.items).length).toBeGreaterThan(4096);
    expect(mockGetVunaMethod).not.toHaveBeenCalledWith(
      expect.anything(), expect.anything(), "vunapos.api.sales.preview_invoice", expect.anything(),
    );
    expect(hook.result.current.items).toHaveLength(25);
  });

  it("keeps and persists a newer user add when durable-cart hydration finishes late", async () => {
    let resolveRead!: (value: unknown) => void;
    mockPosCacheRead.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRead = resolve;
    }));
    const customer = { customer: "CUST-001", customerName: "Example customer" };
    const hook = await renderHook(() => usePosCart({
      customer, posProfile: "POS-001",
      profileCompany: "Company A", profileWarehouse: "Warehouse A",
    }));
    await act(async () => { await hook.result.current.add(item); });
    expect(hook.result.current.items[0].qty).toBe(1);

    await act(async () => {
      resolveRead({
        data: {
          customer,
          data: {
            items: [{ ...item, qty: 3, uom: "Nos" }],
            taxes: [],
            totals: { grand_total: 375, net_total: 375 },
          },
          sourceInvoice: null,
        },
        expiresAt: Date.now() + 60_000,
        fetchedAt: Date.now(),
        isStale: false,
      });
    });
    await waitFor(() => expect(hook.result.current.items[0].qty).toBe(1));
    await waitFor(() => expect(mockPosCacheWrite).toHaveBeenCalledWith(
      expect.objectContaining({ resource: "active-cart" }),
      expect.objectContaining({
        data: expect.objectContaining({
          items: [expect.objectContaining({ item_code: "ITEM-001", qty: 1 })],
        }),
      }),
      expect.any(Number),
    ));
    expect(mockPosCacheWrite).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ data: expect.objectContaining({
        items: [expect.objectContaining({ qty: 3 })],
      }) }),
      expect.anything(),
    );
  });

  it("keeps an offline cart edit when durable-cart hydration finishes late", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    let resolveRead!: (value: unknown) => void;
    mockPosCacheRead.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRead = resolve;
    }));
    const hook = await renderHook(() => usePosCart({
      customer: null, posProfile: "POS-001",
      profileCompany: "Company A", profileWarehouse: "Warehouse A",
    }));
    await act(async () => { await hook.result.current.add(item); });
    await act(async () => { resolveRead({
      data: {
        customer: null,
        data: { items: [{ ...item, qty: 3 }], taxes: [], totals: { grand_total: 375 } },
        sourceInvoice: null,
      },
      expiresAt: Date.now() + 60_000, fetchedAt: Date.now(), isStale: false,
    }); });
    expect(hook.result.current.items[0].qty).toBe(1);
    await waitFor(() => expect(mockPosCacheWrite).toHaveBeenCalledWith(
      expect.objectContaining({ resource: "active-cart" }),
      expect.objectContaining({ data: expect.objectContaining({
        items: [expect.objectContaining({ qty: 1 })],
      }) }),
      expect.any(Number),
    ));
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
  });

  it("retries initial durable-cart restoration if connectivity changes during the read", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    let resolveOldRead!: (value: unknown) => void;
    mockPosCacheRead
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOldRead = resolve; }))
      .mockResolvedValueOnce({
        data: {
          customer: null,
          data: { items: [{ ...item, qty: 2 }], taxes: [], totals: { grand_total: 250 } },
          sourceInvoice: null,
        },
        expiresAt: Date.now() + 60_000, fetchedAt: Date.now(), isStale: false,
      });
    const hook = await renderHook(() => usePosCart({
      customer: null, posProfile: "POS-001",
      profileCompany: "Company A", profileWarehouse: "Warehouse A",
    }));
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "online" });
    await hook.rerender(undefined);
    await waitFor(() => expect(hook.result.current.items[0]?.qty).toBe(2));
    await act(async () => { resolveOldRead({
      data: {
        customer: null,
        data: { items: [{ ...item, qty: 3 }], taxes: [], totals: { grand_total: 375 } },
        sourceInvoice: null,
      },
      expiresAt: Date.now() + 60_000, fetchedAt: Date.now(), isStale: false,
    }); });
    expect(hook.result.current.items[0].qty).toBe(2);
    expect(mockPosCacheRead).toHaveBeenCalledTimes(2);
  });

  it("shows a selected-customer addition immediately while preview runs", async () => {
    const locallyAdded = jest.fn();
    let resolvePreview!: (value: unknown) => void;
    const pendingPreview = new Promise((resolve) => {
      resolvePreview = resolve;
    });
    mockPreviewVunaMethod.mockImplementationOnce(async () => pendingPreview);
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    let addPromise!: Promise<boolean | string>;
    await act(async () => {
      addPromise = hook.result.current.add(item, undefined, locallyAdded);
      await Promise.resolve();
    });
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({ item_code: "ITEM-001", qty: 1, rate: 125 }),
    ]);
    expect(hook.result.current.isUpdating).toBe(false);
    expect(hook.result.current.isBackgroundRefreshing).toBe(true);
    expect(locallyAdded).toHaveBeenCalledTimes(1);

    resolvePreview({
      items: [
        {
          actual_qty: 4,
          amount: 125,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 125,
          uom: "Nos",
        },
      ],
      taxes: [],
      totals: { grand_total: 125, net_total: 125 },
    });
    await act(async () => {
      await addPromise;
    });
    expect(hook.result.current.items[0].available_qty).toBe(4);
  });

  it("re-previews an active cart after POS configuration refresh", async () => {
    const hook = await renderHook<
      ReturnType<typeof usePosCart>,
      { configurationRefreshKey: number }
    >(
      ({ configurationRefreshKey }) =>
        usePosCart({
          configurationRefreshKey,
          customer: { customer: "CUST-001", customerName: "Example customer" },
          posProfile: "POS-001",
        }),
      { initialProps: { configurationRefreshKey: 0 } },
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(1);

    await hook.rerender({ configurationRefreshKey: 1 });
    await waitFor(() => expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2));
    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        customer: "CUST-001",
        pos_profile: "POS-001",
      }),
    );
  });

  it("previews an order as a Sales Order so tracked stock is not allocated while building it", async () => {
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        orderType: "Order",
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });

    expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        customer: "CUST-001",
        invoice_doctype: "Sales Order",
        pos_profile: "POS-001",
      }),
    );
  });

  it("falls back to the stock UOM when one sales UOM cannot be fulfilled", async () => {
    const catalogueItem = {
      actual_qty: 22,
      conversion_factor: 24,
      is_stock_item: true,
      item_code: "F61",
      item_name: "Dairy Joy 200ml",
      price_list_rate: 240,
      rate: 240,
      stock_uom: "Pcs",
      uom: "Carton",
      uoms: [
        { conversion_factor: 1, rate: 10, uom: "Pcs" },
        { conversion_factor: 24, rate: 240, uom: "Carton" },
      ],
    };
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    let result: boolean | string = false;
    await act(async () => {
      result = await hook.result.current.add(catalogueItem);
    });

    expect(result).toBe(
      "Only 22 Pcs available; 1 Carton requires 24 Pcs. Added as Pcs.",
    );
    expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items: '[{"item_code":"F61","qty":1,"uom":"Pcs"}]',
      }),
    );
  });

  it("keeps the selected sales UOM for Sales Orders even when stock is insufficient", async () => {
    const catalogueItem = {
      actual_qty: 22,
      conversion_factor: 24,
      is_stock_item: true,
      item_code: "F61",
      item_name: "Dairy Joy 200ml",
      price_list_rate: 240,
      rate: 240,
      stock_uom: "Pcs",
      uom: "Carton",
      uoms: [
        { conversion_factor: 1, rate: 10, uom: "Pcs" },
        { conversion_factor: 24, rate: 240, uom: "Carton" },
      ],
    };
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        orderType: "Order",
        posProfile: "POS-001",
      }),
    );

    let result: boolean | string = false;
    await act(async () => {
      result = await hook.result.current.add(catalogueItem);
    });

    expect(result).toBe(true);
    expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        invoice_doctype: "Sales Order",
        items: '[{"item_code":"F61","qty":1,"conversion_factor":24,"uom":"Carton"}]',
      }),
    );
  });

  it("keeps cart editing local while server previews are attempted offline", async () => {
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );
    await act(async () => {
      await hook.result.current.add(item);
    });
    expect(hook.result.current.items).toHaveLength(1);
    const requestCount = mockPreviewVunaMethod.mock.calls.length;

    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    await hook.rerender(undefined);
    await act(async () => {
      await hook.result.current.updateQuantity("ITEM-001", 3);
    });
    let wasCleared: boolean | undefined;
    await act(async () => {
      wasCleared = hook.result.current.clear();
    });
    expect(wasCleared).toBe(true);
    await act(async () => {
      await hook.result.current.hold();
    });

    expect(hook.result.current.items).toHaveLength(0);
    expect(mockPreviewVunaMethod.mock.calls.length).toBeGreaterThanOrEqual(requestCount);
    expect(mockPostVunaMethod).not.toHaveBeenCalled();
  });

  it("attempts delivery-charge preview while offline so the request classifies the failure", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    mockGetVunaMethod.mockRejectedValueOnce(new Error("Network unavailable"));
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    let result: unknown;
    await act(async () => {
      result = await hook.result.current.applyDeliveryCharge("DELIVERY", 50);
    });

    expect(result).toBeNull();
    expect(mockGetVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.item.get_item_details",
      expect.objectContaining({ item_code: "DELIVERY" }),
    );
    expect(hook.result.current.error).toBe("Network unavailable");
  });

  it("restores a stale durable cart offline without making it look fresh or writing it back", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    mockPosCacheRead.mockResolvedValue({
      data: {
        customer: { customer: "CUST-001", customerName: "Example customer" },
        data: {
          items: [{ ...item, qty: 1 }],
          taxes: [],
          totals: { grand_total: 125, net_total: 125 },
        },
        priceList: "Standard Selling",
        sourceInvoice: null,
      },
      expiresAt: 1,
      fetchedAt: Date.now() - 60_000,
      isStale: true,
    });

    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
        profileCompany: "Company A",
        profileWarehouse: "Warehouse A",
      }),
    );

    await waitFor(() => expect(hook.result.current.items).toHaveLength(1));
    expect(hook.result.current.cartCacheIsStale).toBe(true);
    expect(hook.result.current.cartCacheLastUpdated).toBeGreaterThan(0);
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
    expect(mockPosCacheWrite).not.toHaveBeenCalled();
  });

  it("does not restore a cart from a prior warehouse after restart when deletion failed", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    const oldCart = {
      data: {
        customer: null,
        data: { items: [{ ...item, qty: 3 }], taxes: [], totals: { grand_total: 375 } },
        sourceInvoice: null,
      },
      expiresAt: Date.now() + 60_000,
      fetchedAt: Date.now(),
      isStale: false,
    };
    // The old row remains durable, as it would after a failed SQLite clear.
    mockPosCacheRead.mockImplementation(async ({ scope }) =>
      !scope.company || scope.company === "Company A" ? oldCart : null);

    const previous = await renderHook(() => usePosCart({
      customer: null, posProfile: "POS-001",
      profileCompany: "Company A", profileWarehouse: "Warehouse A",
    }));
    await waitFor(() => expect(previous.result.current.items).toHaveLength(1));
    await previous.unmount();

    const restarted = await renderHook(() => usePosCart({
      customer: null, posProfile: "POS-001",
      profileCompany: "Company B", profileWarehouse: "Warehouse B",
    }));
    await waitFor(() => expect(mockPosCacheRead).toHaveBeenCalledTimes(2));
    expect(restarted.result.current.items).toHaveLength(0);
    expect(mockPosCacheRead).toHaveBeenLastCalledWith(expect.objectContaining({
      scope: expect.objectContaining({ company: "Company B", warehouse: "Warehouse B" }),
    }));
  });

  it("persists new cart changes only under the verified ERP company and warehouse", async () => {
    const hook = await renderHook(() => usePosCart({
      customer: null, posProfile: "POS-001",
      profileCompany: "Company A", profileWarehouse: "Warehouse A",
    }));
    await act(async () => { await hook.result.current.add(item); });
    await waitFor(() => expect(mockPosCacheWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        resource: "active-cart",
        scope: expect.objectContaining({
          company: "Company A", warehouse: "Warehouse A",
        }),
      }),
      expect.objectContaining({ data: expect.objectContaining({ items: expect.any(Array) }) }),
      expect.any(Number),
    ));
  });

  it("does not load unscoped legacy carts or persist when profile scope is unverifiable", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    const hook = await renderHook(() => usePosCart({
      customer: null, posProfile: "POS-001",
    }));
    await act(async () => { await Promise.resolve(); });
    expect(mockPosCacheRead).not.toHaveBeenCalled();
    expect(hook.result.current.items).toHaveLength(0);
    expect(mockPosCacheWrite).not.toHaveBeenCalled();
  });

  it("does not restore a cart beyond its existing seven-day draft lifetime", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    mockPosCacheRead.mockResolvedValue({
      data: {
        customer: null,
        data: { items: [{ ...item, qty: 3 }], taxes: [], totals: { grand_total: 375 } },
        sourceInvoice: null,
      },
      expiresAt: 0,
      fetchedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
      isStale: true,
    });
    const hook = await renderHook(() => usePosCart({
      customer: null, posProfile: "POS-001",
      profileCompany: "Company A", profileWarehouse: "Warehouse A",
    }));
    await waitFor(() => expect(mockPosCacheRead).toHaveBeenCalledTimes(1));
    expect(hook.result.current.items).toHaveLength(0);
  });

  it("repairs a restored cart after connectivity returns without clearing it", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    mockPosCacheRead.mockResolvedValue({
      data: {
        customer: { customer: "CUST-001", customerName: "Example customer" },
        data: {
          items: [{ ...item, qty: 2 }],
          taxes: [],
          totals: { grand_total: 250, net_total: 250 },
        },
        priceList: "Standard Selling",
        sourceInvoice: null,
      },
      expiresAt: 1,
      fetchedAt: Date.now() - 60_000,
      isStale: true,
    });
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
        profileCompany: "Company A",
        profileWarehouse: "Warehouse A",
      }),
    );
    await waitFor(() => expect(hook.result.current.items[0]?.qty).toBe(2));

    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "online" });
    mockPreviewVunaMethod.mockResolvedValueOnce({
      items: [
        {
          actual_qty: 3,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 2,
          rate: 125,
          uom: "Nos",
        },
      ],
      taxes: [],
      totals: { grand_total: 250, net_total: 250 },
    });
    await hook.rerender(undefined);

    await waitFor(() => expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(1));
    expect(hook.result.current.items[0]).toEqual(
      expect.objectContaining({ item_code: "ITEM-001", qty: 2, available_qty: 3 }),
    );
  });

  it("keeps a temporary cart until a customer is selected, then refreshes it with Frappe", async () => {
    const hook = await renderHook<
      ReturnType<typeof usePosCart>,
      { customer: PosSaleCustomer | null }
    >(({ customer }) => usePosCart({ customer, posProfile: "POS-001" }), {
      initialProps: { customer: null },
    });

    await act(async () => hook.result.current.add(item));
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({ item_code: "ITEM-001", qty: 1 }),
    ]);
    expect(hook.result.current.subtotal).toBe(125);
    expect(hook.result.current.requiresCustomer).toBe(true);

    await hook.rerender({
      customer: { customer: "CUST-001", customerName: "Example customer" },
    });
    await waitFor(() =>
      expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
        "https://vuna.example.com",
        "sid-1",
        "vunapos.api.sales.preview_invoice",
        expect.objectContaining({ customer: "CUST-001" }),
      ),
    );
    expect(hook.result.current.requiresCustomer).toBe(false);

    await act(async () => hook.result.current.updateQuantity("ITEM-001", 3));
    expect(hook.result.current.subtotal).toBe(375);
    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items: '[{"item_code":"ITEM-001","qty":3,"uom":"Nos"}]',
      }),
    );

    await act(async () => hook.result.current.remove("ITEM-001"));
    expect(hook.result.current.items).toEqual([]);

    await act(async () => hook.result.current.add(item));
    await act(async () => hook.result.current.clear());
    expect(hook.result.current.items).toEqual([]);
  });

  it("uses the catalogue sales UOM and restores its price after clearing a customer", async () => {
    const salesUomItem = {
      actual_qty: 120,
      conversion_factor: 24,
      is_stock_item: true,
      item_code: "F61",
      item_name: "Dairy Joy 200ml",
      rate: 544,
      stock_uom: "Pcs",
      uom: "Carton",
    };
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const sentItems = String(params?.items ?? "");
        if (sentItems.includes('"item_code":"F61"')) {
          return {
            items: [
              {
                actual_qty: 120,
                amount: 565,
                is_stock_item: true,
                item_code: "F61",
                item_name: "Dairy Joy 200ml",
                price_list_rate: 565,
                qty: 1,
                rate: 565,
                uom: "Carton",
              },
            ],
            taxes: [],
            totals: { grand_total: 565, net_total: 565 },
          };
        }
        throw new Error("Unexpected request");
      },
    );
    const hook = await renderHook<
      ReturnType<typeof usePosCart>,
      { customer: PosSaleCustomer | null }
    >(({ customer }) => usePosCart({ customer, posProfile: "POS-001" }), {
      initialProps: { customer: null },
    });

    await act(async () => hook.result.current.add(salesUomItem));
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({ rate: 544, uom: "Carton" }),
    ]);

    await hook.rerender({
      customer: { customer: "ABC-CORPS", customerName: "ABC Corps" },
    });
    await waitFor(() =>
      expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
        "https://vuna.example.com",
        "sid-1",
        "vunapos.api.sales.preview_invoice",
        expect.objectContaining({
          customer: "ABC-CORPS",
          items: '[{"item_code":"F61","qty":1,"conversion_factor":24,"uom":"Carton"}]',
        }),
      ),
    );
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({ rate: 565, uom: "Carton" }),
    ]);

    await hook.rerender({ customer: null });
    await waitFor(() =>
      expect(hook.result.current.items).toEqual([
        expect.objectContaining({ rate: 544, uom: "Carton" }),
      ]),
    );
    expect(hook.result.current.subtotal).toBe(544);
  });

  it("recalculates an existing cart when a selected customer is reset to the profile default", async () => {
    const hook = await renderHook<
      ReturnType<typeof usePosCart>,
      { customer: PosSaleCustomer | null }
    >(({ customer }) => usePosCart({ customer, posProfile: "POS-001" }), {
      initialProps: {
        customer: { customer: "CUST-001", customerName: "Example customer" },
      },
    });

    await act(async () => hook.result.current.add(item));
    await hook.rerender({
      customer: {
        customer: "WALK-IN",
        customerName: "Walk-in customer",
        isWalkin: true,
      },
    });

    await waitFor(() =>
      expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
        "https://vuna.example.com",
        "sid-1",
        "vunapos.api.sales.preview_invoice",
        expect.objectContaining({ customer: "WALK-IN" }),
      ),
    );
    expect(hook.result.current.requiresCustomer).toBe(false);
  });

  it("retains unconfirmed quantities and retries the cashier's latest draft", async () => {
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );
    await act(async () => hook.result.current.add(item));
    mockPreviewVunaMethod.mockRejectedValueOnce(new Error("Network error"));

    let addPromise: Promise<boolean | string>;
    await act(async () => {
      addPromise = hook.result.current.add(item);
      await expect(addPromise).rejects.toThrow("Network error");
    });

    await waitFor(() =>
      expect(hook.result.current.error).toBe("Network error"),
    );
    expect(hook.result.current.needsPricing).toBe(true);
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({ qty: 2 }),
    ]);

    await act(async () => {
      await hook.result.current.retry();
    });
    const retryParams = mockPreviewVunaMethod.mock.calls.at(-1)?.[3] as Record<
      string,
      unknown
    >;
    expect(retryParams.items).toBe('[{"item_code":"ITEM-001","qty":2,"uom":"Nos"}]');
    expect(hook.result.current.error).toBeNull();
    expect(hook.result.current.needsPricing).toBe(false);
  });

  it("records ten alternating taps during a delayed preview and only prices the latest basket next", async () => {
    let finishFirst!: (value: unknown) => void;
    let finishLast!: (value: unknown) => void;
    mockPreviewVunaMethod
      .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishLast = resolve; }));
    const hook = await renderHook(() => usePosCart({
      customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001",
    }));
    const adds: Promise<boolean | string>[] = [];
    await act(async () => {
      for (let i = 0; i < 10; i++) {
        adds.push(hook.result.current.add(i % 2 ? { ...item, item_code: "SECOND" } : item));
      }
    });
    expect(hook.result.current.itemCount).toBe(10);
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(1);
    await act(async () => finishFirst({ items: [{ ...item, qty: 1 }], taxes: [], totals: {} }));
    expect(hook.result.current.itemCount).toBe(10);
    expect(hook.result.current.needsPricing).toBe(true);
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2);
    const lines = JSON.parse(mockPreviewVunaMethod.mock.calls[1][3].items);
    expect(lines).toEqual([
      expect.objectContaining({ item_code: "SECOND", qty: 5 }),
      expect.objectContaining({ item_code: item.item_code, qty: 5 }),
    ]);
    await act(async () => {
      finishLast({ items: lines, taxes: [], totals: {} });
      await Promise.all(adds);
    });
    expect(hook.result.current.needsPricing).toBe(false);
    expect(hook.result.current.isUpdating).toBe(false);
  });

  it("updates quantities immediately and coalesces rapid edits without accepting stale totals", async () => {
    const hook = await renderHook(() => usePosCart({ customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001" }));
    await act(async () => { await hook.result.current.add(item); });
    mockPreviewVunaMethod.mockClear();
    let finishFirst!: (value: unknown) => void;
    let finishLast!: (value: unknown) => void;
    mockPreviewVunaMethod
      .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishLast = resolve; }));
    const edits: Promise<unknown>[] = [];
    await act(async () => {
      edits.push(hook.result.current.updateQuantity(item.item_code, 2));
      edits.push(hook.result.current.updateQuantity(item.item_code, 3));
      edits.push(hook.result.current.updateQuantity(item.item_code, 4));
    });
    expect(hook.result.current.items[0]).toMatchObject({ qty: 4, amount: 500 });
    expect(hook.result.current.isUpdating).toBe(false);
    expect(hook.result.current.needsPricing).toBe(true);
    expect(hook.result.current.confirmedPreview).toBeNull();
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(1);
    await act(async () => { finishFirst({ items: [{ ...item, qty: 2 }], taxes: [], totals: {} }); });
    expect(hook.result.current.items[0].qty).toBe(4);
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2);
    expect(JSON.parse(mockPreviewVunaMethod.mock.calls[1][3].items)[0].qty).toBe(4);
    await act(async () => {
      finishLast({ items: [{ ...item, qty: 4 }], taxes: [], totals: { grand_total: 500 } });
      await Promise.all(edits);
    });
    expect(hook.result.current.needsPricing).toBe(false);
    expect(hook.result.current.isBackgroundRefreshing).toBe(false);
  });

  it("shares one nonblocking preview queue across duplicate, UOM, notes, pricing, tracking and remove", async () => {
    const preview = (_site: unknown, _sid: unknown, _method: unknown, params: { items: string }) => ({
      items: JSON.parse(params.items).map((row: Record<string, unknown>) => ({
        ...row, item_name: "Stock item", is_stock_item: true, actual_qty: 100,
        rate: 125, price_list_rate: 125, stock_uom: "Nos",
        uoms: [{ uom: "Nos", conversion_factor: 1 }, { uom: "Box", conversion_factor: 2, rate: 250 }],
      })),
      taxes: [], totals: { grand_total: 250 },
    });
    mockPreviewVunaMethod.mockImplementation(async (...args) => preview(...args as Parameters<typeof preview>));
    const hook = await renderHook(() => usePosCart({
      customer: { customer: "CUST-001", customerName: "Customer" },
      posProfile: "POS-001", verificationKey: "OPEN-1", newItemPosition: "Bottom",
    }));
    await act(async () => { await hook.result.current.add({ ...item, actual_qty: 100 }); });
    mockPreviewVunaMethod.mockClear();
    let rejectFirst!: (error: Error) => void;
    let finishLast!: () => void;
    mockPreviewVunaMethod
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }))
      .mockImplementationOnce((...args) => new Promise(resolve => {
        finishLast = () => resolve(preview(...args as Parameters<typeof preview>));
      }));
    const edits: Promise<unknown>[] = [];
    await act(async () => { edits.push(hook.result.current.duplicateItem("ITEM-001")); });
    expect(hook.result.current.items).toHaveLength(2);
    const copyId = getCartLineId(hook.result.current.items[1]);
    await act(async () => {
      edits.push(hook.result.current.updateUom(copyId, "Box"));
      edits.push(hook.result.current.updateItemNote(copyId, "Keep this"));
      edits.push(hook.result.current.updatePricing(copyId, { type: "discount_percentage", value: 10 }));
      edits.push(hook.result.current.updateBatchAllocations(copyId, [{ batch_no: "B", qty: 2 }]));
      edits.push(hook.result.current.updateSerialAllocations(copyId, [{ serial_no: "S1" }, { serial_no: "S2" }]));
      edits.push(hook.result.current.remove("ITEM-001"));
    });
    expect(hook.result.current.items).toHaveLength(1);
    expect(hook.result.current.items[0]).toMatchObject({
      uom: "Box", conversion_factor: 2, rate: 225, amount: 225,
      item_note: "Keep this", batch_allocations: [{ batch_no: "B", qty: 2 }],
      serial_allocations: [{ serial_no: "S1" }, { serial_no: "S2" }],
    });
    expect(hook.result.current.isUpdating).toBe(false);
    expect(hook.result.current.needsPricing).toBe(true);
    expect(hook.result.current.confirmedPreview).toBeNull();
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(1);
    await act(async () => { rejectFirst(new Error("Insufficient stock")); });
    // A stale rejection must not restore the basket before the newer edits.
    expect(hook.result.current.items[0].item_note).toBe("Keep this");
    expect(hook.result.current.error).toBeNull();
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2);
    await act(async () => { finishLast(); await Promise.all(edits); });
    expect(hook.result.current.needsPricing).toBe(false);
    expect(hook.result.current.confirmedPreview).not.toBeNull();
    expect(getCartLineId(hook.result.current.items[0])).toBe(copyId);
  });

  it("keeps rejected pricing unconfirmed and permits a corrective reset without losing the draft", async () => {
    const hook = await renderHook(() => usePosCart({
      customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001",
    }));
    await act(async () => { await hook.result.current.add(item); });
    mockPreviewVunaMethod.mockRejectedValueOnce(new Error("Discount is not permitted"));
    await act(async () => { await hook.result.current.updatePricing("ITEM-001", { type: "discount_percentage", value: 10 }); });
    expect(hook.result.current.items[0].qty).toBe(1);
    expect(hook.result.current.needsPricing).toBe(true);
    expect(hook.result.current.confirmedPreview).toBeNull();
    expect(hook.result.current.isUpdating).toBe(false);
    expect(hook.result.current.error).toBe("Discount is not permitted");
    await act(async () => { await hook.result.current.updatePricing("ITEM-001"); });
    expect(hook.result.current.needsPricing).toBe(false);
    expect(hook.result.current.error).toBeNull();
  });

  it("preserves a later note when the shared basket fails live stock validation", async () => {
    const hook = await renderHook(() => usePosCart({
      customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001",
    }));
    await act(async () => { await hook.result.current.add(item); });
    let rejectQuantity!: (error: Error) => void;
    mockPreviewVunaMethod
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectQuantity = reject; }))
      .mockRejectedValueOnce(new Error("Insufficient stock"));
    let quantity!: Promise<unknown>;
    let note!: Promise<unknown>;
    await act(async () => {
      quantity = hook.result.current.updateQuantity("ITEM-001", 3);
      note = hook.result.current.updateItemNote("ITEM-001", "Do not lose this");
    });
    await act(async () => {
      rejectQuantity(new Error("Insufficient stock"));
      await Promise.all([quantity, note]);
    });
    expect(hook.result.current.items[0]).toMatchObject({ qty: 3, item_note: "Do not lose this" });
    expect(hook.result.current.needsPricing).toBe(true);
    expect(hook.result.current.error).toBe("Insufficient stock");
    expect(hook.result.current.confirmedPreview).toBeNull();
    expect(hook.result.current.isUpdating).toBe(false);
  });

  it("refuses a UOM exceeding available stock without blocking the unchanged sale", async () => {
    const hook = await renderHook(() => usePosCart({ customer: null, posProfile: "POS-001" }));
    await act(async () => { await hook.result.current.add({
      ...item, uoms: [{ uom: "Box", conversion_factor: 12 }],
    }); });
    let warning: string | undefined;
    await act(async () => { warning = await hook.result.current.updateUom("ITEM-001", "Box"); });
    expect(warning).toContain("available");
    expect(hook.result.current.items[0].uom).toBe("Nos");
    expect(hook.result.current.error).toBeNull();
  });

  it("rejects excessive local quantities before changing the cart or requesting pricing", async () => {
    const hook = await renderHook(() => usePosCart({ customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001" }));
    await act(async () => { await hook.result.current.add(item); });
    mockPreviewVunaMethod.mockClear();
    let warning: string | undefined;
    await act(async () => { warning = await hook.result.current.updateQuantity(item.item_code, 100); });
    expect(warning).toContain("available");
    expect(hook.result.current.items[0].qty).toBe(1);
    expect(hook.result.current.error).toBeNull();
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
  });

  it("restores the previous quantity after a live stock rejection without blocking the valid sale", async () => {
    const hook = await renderHook(() => usePosCart({ customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001" }));
    await act(async () => { await hook.result.current.add(item); });
    mockPreviewVunaMethod.mockRejectedValueOnce(new Error("Insufficient stock"));
    let warning: string | undefined;
    await act(async () => { warning = await hook.result.current.updateQuantity(item.item_code, 3); });
    expect(warning).toBe("Insufficient stock");
    expect(hook.result.current.items[0].qty).toBe(1);
    expect(hook.result.current.error).toBeNull();
    expect(hook.result.current.needsPricing).toBe(false);
  });

  it("retains an unpriced quantity edit on network failure for explicit retry", async () => {
    const hook = await renderHook(() => usePosCart({ customer: { customer: "CUST-001", customerName: "Customer" }, posProfile: "POS-001" }));
    await act(async () => { await hook.result.current.add(item); });
    mockPreviewVunaMethod.mockRejectedValueOnce(new Error("Network unavailable"));
    await act(async () => { await hook.result.current.updateQuantity(item.item_code, 3); });
    expect(hook.result.current.items[0].qty).toBe(3);
    expect(hook.result.current.needsPricing).toBe(true);
    expect(hook.result.current.confirmedPreview).toBeNull();
    expect(hook.result.current.error).toBe("Network unavailable");
    await act(async () => { await hook.result.current.retry(); });
    expect(hook.result.current.items[0].qty).toBe(3);
    expect(hook.result.current.needsPricing).toBe(false);
  });

  it("restores an offline customer's unpriced draft and confirms it on reconnect", async () => {
    const customer = { customer: "WALK-IN", customerName: "Walk-in" };
    const options = { customer, posProfile: "POS-001", profileCompany: "A", profileWarehouse: "W" };
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    const hook = await renderHook(() => usePosCart(options));
    await act(async () => {
      await hook.result.current.add({ ...item, actual_qty: 100, uoms: [{ uom: "Carton", conversion_factor: 12, rate: 1200 }] });
      await hook.result.current.updateQuantity(item.item_code, 3);
      await hook.result.current.updateUom(item.item_code, "Carton");
    });
    expect(hook.result.current.needsPricing).toBe(true);
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
    const draft = mockPosCacheWrite.mock.calls.at(-1)?.[1];
    expect(draft.data.needsPricing).toBe(true);
    await hook.unmount();
    mockPosCacheRead.mockResolvedValueOnce({ data: draft, fetchedAt: Date.now(), isStale: false });
    const restored = await renderHook(() => usePosCart(options));
    await waitFor(() => expect(restored.result.current.itemCount).toBe(3));
    expect(restored.result.current.items[0]).toMatchObject({ uom: "Carton", conversion_factor: 12, amount: 3600 });
    expect(restored.result.current.needsPricing).toBe(true);
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "online" });
    await restored.rerender(undefined);
    await waitFor(() => expect(restored.result.current.needsPricing).toBe(false));
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(1);
  });

  it("creates a validated draft, holds it, then clears the local cart", async () => {
    mockPostVunaMethod
      .mockResolvedValueOnce({ doctype: "Sales Invoice", name: "SINV-0001" })
      .mockResolvedValueOnce({ doctype: "Sales Invoice", name: "SINV-0001" });
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    let heldInvoice: { doctype: string; name: string } | null = null;
    await act(async () => {
      heldInvoice = await hook.result.current.hold();
    });

    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      1,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_invoice_from_cart",
      {
        customer: "CUST-001",
        items: '[{"item_code":"ITEM-001","qty":1,"uom":"Nos"}]',
        pos_profile: "POS-001",
        price_list: undefined,
      },
    );
    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      2,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.hold_invoice",
      { invoice_doctype: "Sales Invoice", invoice_name: "SINV-0001" },
    );
    expect(heldInvoice).toEqual({
      doctype: "Sales Invoice",
      name: "SINV-0001",
    });
    expect(mockInvalidateHeldInvoiceCache).toHaveBeenCalledWith({
      companyUrl: "https://vuna.example.com",
      posProfile: "POS-001",
      sessionId: "sid-1",
    });
    expect(hook.result.current.items).toEqual([]);
  });

  it("creates and holds a Sales Order draft when holding a new order cart", async () => {
    mockPostVunaMethod
      .mockResolvedValueOnce({ doctype: "Sales Order", name: "SAL-ORD-0001" })
      .mockResolvedValueOnce({ doctype: "Sales Order", name: "SAL-ORD-0001" });
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        orderType: "Order",
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.hold();
    });

    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      1,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_invoice_from_cart",
      expect.objectContaining({ invoice_doctype: "Sales Order" }),
    );
    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      2,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.hold_invoice",
      { invoice_doctype: "Sales Order", invoice_name: "SAL-ORD-0001" },
    );
    expect(hook.result.current.items).toEqual([]);
  });

  it("retries holding the same draft instead of creating a duplicate after the hold request fails", async () => {
    mockPostVunaMethod
      .mockResolvedValueOnce({ doctype: "Sales Invoice", name: "SINV-0002" })
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({ doctype: "Sales Invoice", name: "SINV-0002" });
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.hold();
    });
    expect(hook.result.current.holdError).toBe("Network error");
    expect(hook.result.current.hasPendingHold).toBe(true);

    await act(async () => {
      await hook.result.current.hold();
    });

    expect(mockPostVunaMethod).toHaveBeenCalledTimes(3);
    expect(mockPostVunaMethod.mock.calls[2][2]).toBe(
      "vunapos.api.sales.hold_invoice",
    );
    expect(hook.result.current.items).toEqual([]);
  });

  it("restores a held invoice into the cart while retaining its server draft identity", async () => {
    mockPostVunaMethod.mockResolvedValueOnce({
      customer: "CUST-001",
      customer_name: "Example customer",
      doctype: "Sales Invoice",
      items: [
        {
          actual_qty: 4,
          allow_negative_stock: false,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 2,
          rate: 125,
          uom: "Nos",
        },
      ],
      name: "SINV-HELD-001",
      selling_price_list: "Retail",
      taxes: [{ description: "VAT", tax_amount: 40 }],
      totals: { grand_total: 290, net_total: 250 },
    });
    const hook = await renderHook(() =>
      usePosCart({ customer: null, posProfile: "POS-001" }),
    );

    await act(async () => {
      await hook.result.current.restoreHeldInvoice({
        doctype: "Sales Invoice",
        name: "SINV-HELD-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.restore_invoice",
      { invoice_doctype: "Sales Invoice", invoice_name: "SINV-HELD-001" },
    );
    expect(mockInvalidateHeldInvoiceCache).toHaveBeenCalledWith({
      companyUrl: "https://vuna.example.com",
      posProfile: "POS-001",
      sessionId: "sid-1",
    });
    expect(hook.result.current.sourceInvoice).toEqual({
      doctype: "Sales Invoice",
      name: "SINV-HELD-001",
    });
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({ item_code: "ITEM-001", qty: 2 }),
    ]);
    mockPostVunaMethod.mockRejectedValueOnce(new Error("Approval expired"));
    await act(async () => { await expect(hook.result.current.discardSale("old")).rejects.toThrow("Approval expired"); });
    expect(hook.result.current.sourceInvoice?.name).toBe("SINV-HELD-001");
    expect(hook.result.current.items).toHaveLength(1);
    mockPostVunaMethod.mockResolvedValueOnce({items:[], deleted:true});
    mockInvalidateHeldInvoiceCache.mockClear();
    await act(async () => { await hook.result.current.discardSale("valid"); });
    expect(mockPostVunaMethod).toHaveBeenLastCalledWith("https://vuna.example.com","sid-1","vunapos.api.sales.clear_invoice",
      {invoice_doctype:"Sales Invoice", invoice_name:"SINV-HELD-001",manager_pin_token:"valid"});
    expect(hook.result.current.items).toHaveLength(0);
    expect(hook.result.current.sourceInvoice).toBeNull();
    expect(mockInvalidateHeldInvoiceCache).toHaveBeenCalledWith({
      companyUrl: "https://vuna.example.com", posProfile: "POS-001", sessionId: "sid-1",
    });
  });

  it("recalculates the current cart when the cashier switches price lists", async () => {
    const hook = await renderHook<
      ReturnType<typeof usePosCart>,
      { priceList?: string }
    >(
      ({ priceList }) =>
        usePosCart({
          customer: { customer: "CUST-001", customerName: "Example customer" },
          posProfile: "POS-001",
          priceList,
        }),
      { initialProps: { priceList: undefined } },
    );

    await act(async () => hook.result.current.add(item));
    await hook.rerender({ priceList: "Wholesale" });

    await waitFor(() =>
      expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
        "https://vuna.example.com",
        "sid-1",
        "vunapos.api.sales.preview_invoice",
        expect.objectContaining({ price_list: "Wholesale" }),
      ),
    );
  });

  it("treats customer and price-list changes as foreground mutations", async () => {
    const hook = await renderHook<
      ReturnType<typeof usePosCart>,
      { customer: PosSaleCustomer | null; priceList?: string }
    >(
      ({ customer, priceList }) =>
        usePosCart({ customer, posProfile: "POS-001", priceList }),
      {
        initialProps: {
          customer: { customer: "CUST-001", customerName: "Example customer" },
          priceList: undefined,
        },
      },
    );
    await act(async () => hook.result.current.add(item));

    let resolvePreview!: (value: unknown) => void;
    mockPreviewVunaMethod.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolvePreview = resolve;
      }),
    );
    await hook.rerender({
      customer: { customer: "CUST-002", customerName: "Another customer" },
      priceList: "Wholesale",
    });

    await waitFor(() => expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2));
    expect(hook.result.current.isUpdating).toBe(true);
    expect(hook.result.current.isBackgroundRefreshing).toBe(false);

    resolvePreview({
      items: [
        {
          actual_qty: 4,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 125,
          uom: "Nos",
        },
      ],
      taxes: [],
      totals: { grand_total: 125, net_total: 125 },
    });
    await waitFor(() => expect(hook.result.current.isUpdating).toBe(false));
  });

  it("refreshes the cart with a selected Item UOM and lets Frappe provide its conversion factor", async () => {
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItems = JSON.parse(String(params?.items ?? "[]"));
        const uom = cartItems[0]?.uom || "Nos";
        return {
          items: [
            {
              actual_qty: 24,
              allow_negative_stock: false,
              amount: uom === "Box" ? 1200 : 125,
              conversion_factor: uom === "Box" ? 12 : 1,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: 1,
              rate: uom === "Box" ? 1200 : 125,
              uom,
              uoms: [
                { conversion_factor: 1, uom: "Nos" },
                { conversion_factor: 12, uom: "Box" },
              ],
            },
          ],
          taxes: [],
          totals: {
            grand_total: uom === "Box" ? 1200 : 125,
            net_total: uom === "Box" ? 1200 : 125,
          },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.updateUom("ITEM-001", "Box");
    });

    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items: '[{"item_code":"ITEM-001","qty":1,"conversion_factor":12,"uom":"Box"}]',
      }),
    );
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({
        conversion_factor: 12,
        rate: 1200,
        uom: "Box",
      }),
    ]);
  });

  it("validates and persists a trimmed item note through the cart preview", async () => {
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItem = JSON.parse(String(params?.items ?? "[]"))[0];
        return {
          items: [
            {
              actual_qty: 4,
              allow_negative_stock: false,
              amount: 125,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              item_note: cartItem.item_note || null,
              qty: 1,
              rate: 125,
              uom: "Nos",
            },
          ],
          taxes: [],
          totals: { grand_total: 125, net_total: 125 },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.updateItemNote(
        "ITEM-001",
        "  Handle with care  ",
      );
    });

    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items:
          '[{"item_code":"ITEM-001","item_note":"Handle with care","qty":1,"uom":"Nos"}]',
      }),
    );
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({ item_note: "Handle with care" }),
    ]);

    await act(async () => {
      await hook.result.current.updateItemNote("ITEM-001", "x".repeat(501));
    });
    expect(hook.result.current.error).toBe(
      "Item notes cannot exceed 500 characters.",
    );
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2);
  });

  it("sends permitted manual pricing overrides through the authoritative cart preview", async () => {
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItem = JSON.parse(String(params?.items ?? "[]"))[0];
        const override = cartItem.pricing_override;
        const priceListRate = 125;
        const rate =
          override?.type === "discount_percentage" ? 112.5 : priceListRate;
        return {
          items: [
            {
              actual_qty: 4,
              allow_negative_stock: false,
              amount: rate,
              discount_percentage:
                override?.type === "discount_percentage" ? 10 : 0,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              price_list_rate: priceListRate,
              pricing_override_by: override ? "cashier@example.com" : null,
              qty: 1,
              rate,
              uom: "Nos",
            },
          ],
          taxes: [],
          totals: { grand_total: rate, net_total: rate },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.updatePricing("ITEM-001", {
        type: "discount_percentage",
        value: 10,
      });
    });

    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items:
          '[{"item_code":"ITEM-001","pricing_override":{"type":"discount_percentage","value":10},"qty":1,"uom":"Nos"}]',
      }),
    );
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({
        discount_percentage: 10,
        pricing_override: { type: "discount_percentage", value: 10 },
        pricing_override_by: "cashier@example.com",
        rate: 112.5,
      }),
    ]);

    await act(async () => {
      await hook.result.current.updatePricing("ITEM-001", {
        type: "discount_percentage",
        value: 101,
      });
    });
    expect(hook.result.current.error).toBe(
      "Enter a valid non-negative pricing value.",
    );
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2);
  });

  it("persists a manual batch allocation through Frappe before checkout", async () => {
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItem = JSON.parse(String(params?.items ?? "[]"))[0];
        return {
          items: [
            {
              actual_qty: 4,
              allow_negative_stock: false,
              amount: 125,
              batch_allocations: cartItem.batch_allocations || [],
              has_batch_no: true,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: 1,
              rate: 125,
              uom: "Nos",
            },
          ],
          taxes: [],
          totals: { grand_total: 125, net_total: 125 },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.updateBatchAllocations("ITEM-001", [
        {
          available_qty: 4,
          batch_no: "BATCH-001",
          expiry_date: "2027-01-01",
          qty: 1,
        },
      ]);
    });

    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items:
          '[{"batch_allocations":[{"batch_no":"BATCH-001","qty":1}],"item_code":"ITEM-001","qty":1,"uom":"Nos"}]',
      }),
    );
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({
        batch_allocations: [
          expect.objectContaining({ batch_no: "BATCH-001", qty: 1 }),
        ],
      }),
    ]);
  });

  it("clears tracking allocations when quantity increases or the same item is added again", async () => {
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItem = JSON.parse(String(params?.items ?? "[]"))[0];
        const quantity = Number(cartItem.qty);
        return {
          items: [
            {
              actual_qty: 4,
              allow_negative_stock: false,
              amount: quantity * 125,
              batch_allocations: cartItem.batch_allocations?.length
                ? cartItem.batch_allocations
                : [{ batch_no: "BATCH-001", qty: quantity }],
              has_batch_no: true,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: quantity,
              rate: 125,
              uom: "Nos",
            },
          ],
          taxes: [],
          totals: { grand_total: quantity * 125, net_total: quantity * 125 },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    expect(hook.result.current.items[0].batch_allocations).toEqual([
      expect.objectContaining({ batch_no: "BATCH-001", qty: 1 }),
    ]);

    await act(async () => {
      await hook.result.current.add(item);
    });

    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items: '[{"item_code":"ITEM-001","qty":2,"uom":"Nos"}]',
      }),
    );
    expect(hook.result.current.items[0]).toEqual(
      expect.objectContaining({
        batch_allocations: [
          expect.objectContaining({ batch_no: "BATCH-001", qty: 2 }),
        ],
        qty: 2,
      }),
    );
  });

  it("keeps background configuration repair separate from user mutation state", async () => {
    const hook = await renderHook<
      ReturnType<typeof usePosCart>,
      { configurationRefreshKey: number }
    >(
      ({ configurationRefreshKey }) =>
        usePosCart({
          configurationRefreshKey,
          customer: { customer: "CUST-001", customerName: "Example customer" },
          posProfile: "POS-001",
        }),
      { initialProps: { configurationRefreshKey: 0 } },
    );
    await act(async () => {
      await hook.result.current.add(item);
    });

    let resolveRefresh!: (value: unknown) => void;
    mockPreviewVunaMethod.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    await hook.rerender({ configurationRefreshKey: 1 });
    await waitFor(() => expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2));
    expect(hook.result.current.isUpdating).toBe(false);
    expect(hook.result.current.isBackgroundRefreshing).toBe(true);

    resolveRefresh({
      items: [
        {
          actual_qty: 4,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 125,
          uom: "Nos",
        },
      ],
      taxes: [],
      totals: { grand_total: 125, net_total: 125 },
    });
    await waitFor(() => expect(hook.result.current.isBackgroundRefreshing).toBe(false));
  });

  it("clears batch and serial allocations when changing UOM", async () => {
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItem = JSON.parse(String(params?.items ?? "[]"))[0];
        const uom = cartItem.uom || "Nos";
        return {
          items: [
            {
              actual_qty: 12,
              allow_negative_stock: false,
              amount: uom === "Box" ? 1200 : 125,
              batch_allocations: cartItem.batch_allocations || [],
              conversion_factor: uom === "Box" ? 12 : 1,
              has_batch_no: true,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: 1,
              rate: uom === "Box" ? 1200 : 125,
              serial_allocations: cartItem.serial_allocations || [],
              uom,
              uoms: [
                { conversion_factor: 1, uom: "Nos" },
                { conversion_factor: 12, uom: "Box" },
              ],
            },
          ],
          taxes: [],
          totals: {
            grand_total: uom === "Box" ? 1200 : 125,
            net_total: uom === "Box" ? 1200 : 125,
          },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
      await hook.result.current.updateBatchAllocations("ITEM-001", [
        { batch_no: "BATCH-001", qty: 1 },
      ]);
      await hook.result.current.updateSerialAllocations("ITEM-001", [
        { serial_no: "SERIAL-001" },
      ]);
      await hook.result.current.updateUom("ITEM-001", "Box");
    });

    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items: '[{"item_code":"ITEM-001","qty":1,"conversion_factor":12,"uom":"Box"}]',
      }),
    );
  });

  it("persists an exact serial selection through Frappe before checkout", async () => {
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItem = JSON.parse(String(params?.items ?? "[]"))[0];
        return {
          items: [
            {
              actual_qty: 4,
              allow_negative_stock: false,
              amount: 125,
              has_serial_no: true,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: 1,
              rate: 125,
              serial_allocations: cartItem.serial_allocations || [],
              uom: "Nos",
            },
          ],
          taxes: [],
          totals: { grand_total: 125, net_total: 125 },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.updateSerialAllocations("ITEM-001", [
        { serial_no: "SERIAL-001" },
      ]);
    });

    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items:
          '[{"item_code":"ITEM-001","qty":1,"serial_allocations":[{"serial_no":"SERIAL-001"}],"uom":"Nos"}]',
      }),
    );
    expect(hook.result.current.items).toEqual([
      expect.objectContaining({
        serial_allocations: [{ serial_no: "SERIAL-001" }],
      }),
    ]);
  });

  it("adds the configured delivery item with its server-approved rate override", async () => {
    mockGetVunaMethod.mockResolvedValue({
      actual_qty: null,
      is_stock_item: false,
      item_code: "DELIVERY",
      item_name: "Delivery charge",
      rate: 0,
      stock_uom: "Nos",
    });
    mockPreviewVunaMethod.mockImplementation(
      async (_companyUrl, _sessionId, _method, params) => {
        const cartItems = JSON.parse(String(params?.items ?? "[]"));
        return {
          items: cartItems.map(
            (cartItem: {
              item_code: string;
              pricing_override?: { value: number };
              qty: number;
              uom?: string;
            }) => ({
              actual_qty: null,
              allow_negative_stock: false,
              amount: cartItem.pricing_override?.value || 125,
              is_stock_item: cartItem.item_code !== "DELIVERY",
              item_code: cartItem.item_code,
              item_name:
                cartItem.item_code === "DELIVERY"
                  ? "Delivery charge"
                  : "Stock item",
              qty: cartItem.qty,
              rate: cartItem.pricing_override?.value || 125,
              uom: cartItem.uom || "Nos",
            }),
          ),
          taxes: [],
          totals: { grand_total: 175, net_total: 175 },
        };
      },
    );
    const hook = await renderHook(() =>
      usePosCart({
        customer: { customer: "CUST-001", customerName: "Example customer" },
        posProfile: "POS-001",
      }),
    );

    await act(async () => {
      await hook.result.current.add(item);
    });
    await act(async () => {
      await hook.result.current.applyDeliveryCharge("DELIVERY", 50);
    });

    expect(mockGetVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.item.get_item_details",
      {
        customer: "CUST-001",
        item_code: "DELIVERY",
        pos_profile: "POS-001",
      },
    );
    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items:
          '[{"item_code":"ITEM-001","qty":1,"uom":"Nos"},{"item_code":"DELIVERY","pricing_override":{"type":"rate","value":50},"qty":1,"uom":"Nos"}]',
      }),
    );
    expect(hook.result.current.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          item_code: "DELIVERY",
          pricing_override: { type: "rate", value: 50 },
          rate: 50,
        }),
      ]),
    );
  });
});
