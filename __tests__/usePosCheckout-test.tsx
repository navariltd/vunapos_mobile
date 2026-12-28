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

const mockInvalidateSaleCache = jest.fn();
jest.mock("@/services/posCacheInvalidation", () => ({
  invalidateSaleCache: (...args: unknown[]) => mockInvalidateSaleCache(...args),
}));
const mockRefreshSoldItemStock = jest.fn();
jest.mock("@/services/posInventoryRefresh", () => ({
  refreshSoldItemStock: (...args: unknown[]) => mockRefreshSoldItemStock(...args),
}));
const mockRegisterQueuedCheckout = jest.fn();
jest.mock("@/sync/queuedCheckoutRegistry", () => ({
  registerQueuedCheckout: (...args: unknown[]) =>
    mockRegisterQueuedCheckout(...args),
}));

import { useAppSession } from "@/features/auth/AppSessionProvider";
import {
  usePosCheckoutPreview,
  useSubmitPosCheckout,
} from "@/features/pos/hooks/usePosCheckout";
import { FrappeClientError, getVunaMethod } from "@/services/frappeClient";
import { previewKey, toCartPayload } from "@/features/pos/cartPreview";

const mockUseAppSession = jest.mocked(useAppSession);
const mockGetVunaMethod = jest.mocked(getVunaMethod);
const mockPostVunaMethod = mockOtherPostVunaMethod;
const invalidateSession = jest.fn();
const item = {
  allow_negative_stock: false,
  available_qty: 4,
  is_stock_item: true,
  item_code: "ITEM-001",
  item_name: "Stock item",
  qty: 2,
  rate: 125,
  uom: "Nos",
};

describe("POS checkout hooks", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "online" });
    mockInvalidateSaleCache.mockResolvedValue(undefined);
    mockRefreshSoldItemStock.mockResolvedValue(undefined);
    mockUseAppSession.mockReturnValue({
      companyUrl: "https://vuna.example.com",
      invalidateSession,
      sessionId: "sid-1",
    } as unknown as ReturnType<typeof useAppSession>);
  });

  afterEach(async () => {
    await cleanup();
  });

  it("requests a server preview with only cart data needed for pricing and stock validation", async () => {
    mockPreviewVunaMethod.mockResolvedValue({
      totals: { grand_total: 290, net_total: 250 },
    });
    const hook = await renderHook(() =>
      usePosCheckoutPreview({
        customer: "CUST-001",
        items: [item],
        posProfile: "POS-001",
      }),
    );

    await waitFor(() =>
      expect(hook.result.current.data).toEqual({
        totals: { grand_total: 290, net_total: 250 },
      }),
    );
    expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      {
        customer: "CUST-001",
        items: '[{"item_code":"ITEM-001","qty":2,"uom":"Nos"}]',
        pos_profile: "POS-001",
      },
      expect.any(AbortSignal),
    );
  });

  it.each(["exact", "unchanged after one hour", "clock rollback", "customer", "quantity", "session", "loyalty", "unit", "price list", "profile", "configuration"])(
    "only skips the opening preview for an exact server confirmation: %s",
    async scenario => {
      const response = { items: [], totals: { grand_total: 290 } };
      const confirmed = {
        confirmedAt: Date.now() - (scenario === "unchanged after one hour" ? 3_600_000 : scenario === "clock rollback" ? -60_000 : 0),
        key: previewKey("https://vuna.example.com", scenario === "session" ? "old" : "sid-1",
          "POS-001", "OPEN-1", "CUST-001", undefined, JSON.stringify(toCartPayload([item]))),
        response,
      };
      mockPreviewVunaMethod.mockResolvedValue({ items: [], totals: { grand_total: 300 } });
      const hook = await renderHook(() => usePosCheckoutPreview({
        customer: scenario === "customer" ? "OTHER" : "CUST-001",
        items: [{ ...item, qty: scenario === "quantity" ? 3 : item.qty, conversion_factor: scenario === "unit" ? 12 : 1 }],
        verificationKey: scenario === "configuration" ? "OPEN-2" : "OPEN-1",
        posProfile: scenario === "profile" ? "OTHER" : "POS-001",
        priceList: scenario === "price list" ? "Retail" : undefined,
        loyaltyPoints: scenario === "loyalty" ? 1 : 0,
      }, confirmed));
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      const reuse = scenario === "exact" || scenario === "unchanged after one hour";
      expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(reuse ? 0 : 1);
      expect(hook.result.current.data?.totals.grand_total).toBe(reuse ? 290 : 300);
    },
  );

  it("refreshes reused pricing only when explicitly requested before payment", async () => {
    const input = { customer: "CUST-001", items: [item], posProfile: "POS-001", verificationKey: "OPEN-1" };
    const confirmed = {
      confirmedAt: Date.now() - 3_600_000,
      key: previewKey("https://vuna.example.com", "sid-1", "POS-001", "OPEN-1", "CUST-001", undefined, JSON.stringify(toCartPayload([item]))),
      response: { items: [], totals: { grand_total: 290 } },
    };
    const hook = await renderHook(() => usePosCheckoutPreview(input, confirmed));
    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
    mockPreviewVunaMethod.mockResolvedValueOnce({ items: [], totals: { grand_total: 300 } });
    await act(async () => { await hook.result.current.revalidate(); });
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(1);
    expect(hook.result.current.data?.totals.grand_total).toBe(300);
    mockPreviewVunaMethod.mockRejectedValueOnce(new Error("offline"));
    await expect(hook.result.current.revalidate()).rejects.toThrow("offline");
    expect(hook.result.current.data?.totals.grand_total).toBe(300);
  });

  it("previews a large checkout cart in a POST body instead of a GET URL", async () => {
    const items = Array.from({ length: 25 }, (_, index) => ({
      ...item,
      item_code: `ITEM-${index}-${"X".repeat(160)}`,
      qty: index + 1,
    }));
    mockPreviewVunaMethod.mockResolvedValue({
      totals: { grand_total: 290, net_total: 250 },
    });
    mockGetVunaMethod.mockResolvedValue({
      totals: { grand_total: 290, net_total: 250 },
    });

    const hook = await renderHook(() => usePosCheckoutPreview({
      customer: "CUST-001", items, posProfile: "POS-001",
    }));
    await waitFor(() => expect(hook.result.current.data?.totals.grand_total).toBe(290));

    const request = mockPreviewVunaMethod.mock.calls.find((call) =>
      call[2] === "vunapos.api.sales.preview_invoice");
    expect(request).toBeDefined();
    expect(String(request?.[3]?.items).length).toBeGreaterThan(4096);
    expect(mockGetVunaMethod).not.toHaveBeenCalledWith(
      expect.anything(), expect.anything(), "vunapos.api.sales.preview_invoice", expect.anything(),
    );
    expect(mockPostVunaMethod).not.toHaveBeenCalled();
  });

  it("recalculates loyalty for a large cart without putting it in a GET URL", async () => {
    const items = Array.from({ length: 25 }, (_, index) => ({
      ...item,
      item_code: `ITEM-${index}-${"X".repeat(160)}`,
    }));
    mockPreviewVunaMethod.mockResolvedValue({
      totals: { grand_total: 290, net_total: 250 },
    });
    const hook = await renderHook(() => usePosCheckoutPreview({
      customer: "CUST-001", items, posProfile: "POS-001",
    }));
    await waitFor(() => expect(hook.result.current.data).not.toBeNull());

    await act(async () => hook.result.current.previewLoyalty(10));
    expect(mockPreviewVunaMethod).toHaveBeenLastCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({
        items: expect.any(String),
        loyalty_points: 10,
      }),
    );
    expect(String(mockPreviewVunaMethod.mock.calls.at(-1)?.[3]?.items).length)
      .toBeGreaterThan(4096);
    expect(mockGetVunaMethod).not.toHaveBeenCalled();
  });

  it("re-previews the cart with requested loyalty points so the server validates the redemption", async () => {
    mockPreviewVunaMethod.mockResolvedValue({
      loyalty_amount: 20,
      loyalty_points: 10,
      totals: { grand_total: 290, net_total: 250 },
    });
    const hook = await renderHook(() =>
      usePosCheckoutPreview({
        customer: "CUST-001",
        items: [item],
        loyaltyPoints: 10,
        posProfile: "POS-001",
      }),
    );

    await waitFor(() =>
      expect(hook.result.current.data?.loyalty_amount).toBe(20),
    );
    expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      {
        customer: "CUST-001",
        items: '[{"item_code":"ITEM-001","qty":2,"uom":"Nos"}]',
        loyalty_points: 10,
        pos_profile: "POS-001",
      },
      expect.any(AbortSignal),
    );
  });

  it("keeps the last valid preview while a newer preview revalidates", async () => {
    const initial = {
      items: [{ item_code: "ITEM-001", item_name: "Stock item", amount: 250, qty: 2 }],
      totals: { grand_total: 290, net_total: 250 },
    };
    mockPreviewVunaMethod.mockResolvedValueOnce(initial);
    const hook = await renderHook(
      ({ quantity }: { quantity: number }) =>
        usePosCheckoutPreview({
          customer: "CUST-001",
          items: [{ ...item, qty: quantity }],
          posProfile: "POS-001",
        }),
      { initialProps: { quantity: 2 } },
    );
    await waitFor(() => expect(hook.result.current.data).toEqual(initial));

    let resolveNext!: (value: unknown) => void;
    mockPreviewVunaMethod.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveNext = resolve;
      }),
    );
    await hook.rerender({ quantity: 3 });

    expect(hook.result.current.isLoading).toBe(true);
    expect(hook.result.current.data).toEqual(initial);

    resolveNext({
      items: [{ item_code: "ITEM-001", item_name: "Stock item", amount: 375, qty: 3 }],
      totals: { grand_total: 435, net_total: 375 },
    });
    await waitFor(() => expect(hook.result.current.data?.totals.grand_total).toBe(435));
    expect(hook.result.current.isLoading).toBe(false);
  });

  it("requires a fresh preview after session closure and recovery, even for the same opening", async () => {
    const original = { totals: { grand_total: 290, net_total: 250 } };
    mockPreviewVunaMethod.mockResolvedValueOnce(original);
    const hook = await renderHook(
      ({ ready }: { ready: boolean }) => usePosCheckoutPreview(ready ? {
        customer: "CUST-001",
        items: [item],
        posProfile: "POS-001",
        verificationKey: "OPEN-001",
      } : null),
      { initialProps: { ready: true } },
    );
    await waitFor(() => expect(hook.result.current.data).toEqual(original));
    await hook.rerender({ ready: false });
    expect(hook.result.current.data).toBeNull();

    let finishRecovery!: (value: unknown) => void;
    mockPreviewVunaMethod.mockImplementationOnce(() => new Promise((resolve) => {
      finishRecovery = resolve;
    }));
    await hook.rerender({ ready: true });
    expect(hook.result.current.data).toEqual(original);
    expect(hook.result.current.isLoading).toBe(true);
    await act(async () => finishRecovery({ totals: { grand_total: 300, net_total: 259 } }));
    await waitFor(() => expect(hook.result.current.data?.totals.grand_total).toBe(300));
    expect(hook.result.current.isLoading).toBe(false);
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2);
  });

  it("revalidates an unchanged cart when transaction-affecting configuration changes", async () => {
    const original = { totals: { grand_total: 290, net_total: 250 } };
    mockPreviewVunaMethod.mockResolvedValueOnce(original);
    const hook = await renderHook(
      ({ configuration }: { configuration: string }) => usePosCheckoutPreview({
        customer: "CUST-001",
        items: [item],
        posProfile: "POS-001",
        verificationKey: `OPEN-001:${configuration}`,
      }),
      { initialProps: { configuration: "tax-a" } },
    );
    await waitFor(() => expect(hook.result.current.data).toEqual(original));
    let finishRevalidation!: (value: unknown) => void;
    mockPreviewVunaMethod.mockImplementationOnce(() => new Promise((resolve) => {
      finishRevalidation = resolve;
    }));
    await hook.rerender({ configuration: "tax-b" });
    expect(hook.result.current.data).toEqual(original);
    expect(hook.result.current.isLoading).toBe(true);
    await act(async () => finishRevalidation({ totals: { grand_total: 310, net_total: 250 } }));
    await waitFor(() => expect(hook.result.current.data?.totals.grand_total).toBe(310));
    expect(mockPreviewVunaMethod).toHaveBeenCalledTimes(2);
  });

  it("keeps the last valid preview when revalidation fails", async () => {
    const initial = { totals: { grand_total: 290, net_total: 250 } };
    mockPreviewVunaMethod.mockResolvedValueOnce(initial);
    const hook = await renderHook(
      ({ quantity }: { quantity: number }) =>
        usePosCheckoutPreview({
          customer: "CUST-001",
          items: [{ ...item, qty: quantity }],
          posProfile: "POS-001",
        }),
      { initialProps: { quantity: 2 } },
    );
    await waitFor(() => expect(hook.result.current.data).toEqual(initial));
    mockPreviewVunaMethod.mockRejectedValueOnce(new Error("Connection interrupted"));
    await hook.rerender({ quantity: 3 });

    await waitFor(() =>
      expect(hook.result.current.error).toBe("Connection interrupted"),
    );
    expect(hook.result.current.data).toEqual(initial);
    expect(hook.result.current.isLoading).toBe(false);
  });

  it("does not let an aborted, out-of-order preview overwrite the newer result", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    mockPreviewVunaMethod.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const hook = await renderHook(
      ({ quantity }: { quantity: number }) =>
        usePosCheckoutPreview({
          customer: "CUST-001",
          items: [{ ...item, qty: quantity }],
          posProfile: "POS-001",
        }),
      { initialProps: { quantity: 2 } },
    );

    await waitFor(() => expect(resolvers).toHaveLength(1));
    await hook.rerender({ quantity: 3 });
    await waitFor(() => expect(resolvers).toHaveLength(2));

    resolvers[1]({ totals: { grand_total: 435, net_total: 375 } });
    await waitFor(() => expect(hook.result.current.data?.totals.grand_total).toBe(435));

    // Simulate a transport that resolves after AbortController has fired.
    resolvers[0]({ totals: { grand_total: 290, net_total: 250 } });
    await act(async () => {
      await Promise.resolve();
    });
    expect(hook.result.current.data?.totals.grand_total).toBe(435);
  });

  it("submits a checkout with serialized cart, payment allocation, and a retry-safe key", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-0001",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());
    let result:
      Awaited<ReturnType<typeof hook.result.current.submit>> | undefined;

    await act(async () => {
      result = await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(result).toEqual({ doctype: "Sales Invoice", name: "SINV-0001" });
    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      {
        customer: "CUST-001",
        idempotency_key: expect.stringMatching(/^mobile-checkout-/),
        items: '[{"item_code":"ITEM-001","qty":2,"uom":"Nos"}]',
        payments: '[{"amount":290,"mode_of_payment":"Cash"}]',
        pos_profile: "POS-001",
      },
    );
    expect(mockInvalidateSaleCache).toHaveBeenCalledWith({
      companyUrl: "https://vuna.example.com",
      posProfile: "POS-001",
      sessionId: "sid-1",
      sourceInvoice: undefined,
    });
  });

  it("refreshes only sold item rows after a successful submission", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-0002",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item, { ...item, qty: 1 }],
        orderType: "Invoice",
        payments: [{ amount: 375, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        priceList: "Standard Selling",
      });
    });

    expect(mockPreviewVunaMethod).not.toHaveBeenCalled();
    expect(mockRefreshSoldItemStock).toHaveBeenCalledWith({
      companyUrl: "https://vuna.example.com",
      items: [item, { ...item, qty: 1 }],
      posProfile: "POS-001",
      sessionId: "sid-1",
    });
  });

  it("returns an accepted sale before background stock repair finishes", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-FAST-001",
    });
    let finishStockRefresh: (() => void) | undefined;
    mockRefreshSoldItemStock.mockImplementationOnce(
      () => new Promise<void>((resolve) => { finishStockRefresh = resolve; }),
    );
    const hook = await renderHook(() => useSubmitPosCheckout());
    let result: Awaited<ReturnType<typeof hook.result.current.submit>> = null;

    await act(async () => {
      result = await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(result).toEqual({ doctype: "Sales Invoice", name: "SINV-FAST-001" });
    expect(mockRefreshSoldItemStock).toHaveBeenCalledTimes(1);
    finishStockRefresh?.();
  });

  it("registers queued invoice and order context for later targeted reconciliation", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Order",
      name: "SAL-ORD-QUEUE-001",
      queue_status: "Queued",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Order",
        payments: [],
        posProfile: "POS-001",
      });
    });

    expect(mockRegisterQueuedCheckout).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "SAL-ORD-QUEUE-001",
      expect.objectContaining({
        customer: "CUST-001",
        items: [item],
        posProfile: "POS-001",
      }),
    );
    expect(mockRefreshSoldItemStock).not.toHaveBeenCalled();
  });

  it("applies the configured first workflow action only after the server creates a draft", async () => {
    mockPostVunaMethod
      .mockResolvedValueOnce({
        docstatus: 0,
        doctype: "Sales Invoice",
        name: "SINV-WORKFLOW-001",
      })
      .mockResolvedValueOnce({
        docstatus: 1,
        doctype: "Sales Invoice",
        name: "SINV-WORKFLOW-001",
      });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        workflowAction: "Approve",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      2,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.profile.apply_workflow_action",
      {
        action: "Approve",
        doctype: "Sales Invoice",
        docname: "SINV-WORKFLOW-001",
        pos_profile: "POS-001",
      },
    );
    expect(hook.result.current.workflowError).toBeNull();
  });

  it("keeps a created workflow draft visible when ERPNext rejects its action", async () => {
    mockPostVunaMethod
      .mockResolvedValueOnce({
        docstatus: 0,
        doctype: "Sales Invoice",
        name: "SINV-WORKFLOW-002",
      })
      .mockRejectedValueOnce(new Error("Action is not allowed for this user."));
    const hook = await renderHook(() => useSubmitPosCheckout());
    let result: Awaited<ReturnType<typeof hook.result.current.submit>> = null;

    await act(async () => {
      result = await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        workflowAction: "Approve",
      });
    });

    expect(result).toEqual({
      docstatus: 0,
      doctype: "Sales Invoice",
      name: "SINV-WORKFLOW-002",
      workflowActionError: "Action is not allowed for this user.",
    });
    expect(hook.result.current.workflowError).toBe(
      "Action is not allowed for this user.",
    );
  });

  it("attempts submission when reachability is unknown and lets the client classify failure", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "unknown" });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalled();
  });

  it("attempts submission while offline and keeps the checkout key for a safe retry", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    mockPostVunaMethod.mockRejectedValue(new Error("Network request failed"));
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });
    const firstKey = (mockPostVunaMethod.mock.calls[0]?.[3] as Record<string, unknown>)
      .idempotency_key;

    expect(mockPostVunaMethod).toHaveBeenCalled();
    expect(hook.result.current.error).toBe("Network request failed");

    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-RETRY-001",
    });
    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect((mockPostVunaMethod.mock.calls[1]?.[3] as Record<string, unknown>)
      .idempotency_key).toBe(firstKey);
  });

  it("serializes configured checkout values only when the cashier supplied them", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-FIELDS-001",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        checkoutFields: {
          custom_delivery_note: "",
          custom_project: "PROJ-001",
          custom_terms_accepted: "0",
        },
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({
        checkout_fields: JSON.stringify({
          custom_project: "PROJ-001",
          custom_terms_accepted: "0",
        }),
      }),
    );
  });

  it("keeps the server validation message when configured checkout values are rejected", async () => {
    mockPostVunaMethod.mockRejectedValue(
      new Error("Purchase order is required before checkout."),
    );
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        checkoutFields: { custom_purchase_order: "PO-001" },
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(hook.result.current.error).toBe(
      "Purchase order is required before checkout.",
    );
    expect(hook.result.current.isRequiredFieldError).toBe(false);
  });

  it("turns ERPNext mandatory fields into readable checkout guidance", async () => {
    mockPostVunaMethod.mockRejectedValue(
      new Error("[Sales Order, SAL-ORD-2026-00142]:shipping_address_name"),
    );
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Order",
        payments: [],
        posProfile: "POS-001",
      });
    });

    expect(hook.result.current.error).toBe(
      "Shipping address is required. Select one in the cart and try again.",
    );
    expect(hook.result.current.isRequiredFieldError).toBe(true);
  });

  it("formats multiple ERPNext mandatory fields without leaking document identifiers", async () => {
    mockPostVunaMethod.mockRejectedValue(
      new Error("[Sales Order, SAL-ORD-2026-00142]:delivery_date, custom_purchase_order"),
    );
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Order",
        payments: [],
        posProfile: "POS-001",
      });
    });

    expect(hook.result.current.error).toBe(
      "Delivery date and purchase order are required.",
    );
    expect(hook.result.current.isRequiredFieldError).toBe(true);
  });

  it("hides unrecognized ERPNext mandatory details and clears the toast-only state for retry", async () => {
    mockPostVunaMethod.mockRejectedValue(
      Object.assign(new FrappeClientError("Internal mandatory field details", "api"), {
        domainCode: "MandatoryError",
      }),
    );
    const hook = await renderHook(() => useSubmitPosCheckout());
    const input = {
      customer: "CUST-001",
      isCreditSale: false,
      items: [item],
      orderType: "Order" as const,
      payments: [],
      posProfile: "POS-001",
    };

    await act(async () => {
      await hook.result.current.submit(input);
    });
    expect(hook.result.current.error).toBe(
      "Required sale details are missing. Review the cart and checkout, then try again.",
    );
    expect(hook.result.current.isRequiredFieldError).toBe(true);

    mockPostVunaMethod.mockRejectedValue(new Error("Network request failed"));
    await act(async () => {
      await hook.result.current.submit(input);
    });
    expect(hook.result.current.error).toBe("Network request failed");
    expect(hook.result.current.isRequiredFieldError).toBe(false);
  });

  it("updates and submits the restored draft instead of creating a new invoice", async () => {
    mockPostVunaMethod
      .mockResolvedValueOnce({
        doctype: "Sales Invoice",
        name: "SINV-HELD-001",
      })
      .mockResolvedValueOnce({
        doctype: "Sales Invoice",
        name: "SINV-HELD-001",
      });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        sourceInvoice: { doctype: "Sales Invoice", name: "SINV-HELD-001" },
      });
    });

    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      1,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.update_invoice_from_cart",
      {
        customer: "CUST-001",
        invoice_doctype: "Sales Invoice",
        invoice_name: "SINV-HELD-001",
        items: '[{"item_code":"ITEM-001","qty":2,"uom":"Nos"}]',
        price_list: undefined,
      },
    );
    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      2,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.checkout_invoice",
      expect.objectContaining({
        invoice_doctype: "Sales Invoice",
        invoice_name: "SINV-HELD-001",
        payments: '[{"amount":290,"mode_of_payment":"Cash"}]',
      }),
    );
  });

  it("saves an edited workflow Sales Order without replaying its initial transition", async () => {
    const savedOrder = {
      docstatus: 0,
      doctype: "Sales Order",
      name: "SAL-ORD-00141",
      workflow_state: "Pending Payment Confirmation",
    };
    mockPostVunaMethod
      .mockResolvedValueOnce(savedOrder)
      .mockResolvedValueOnce(savedOrder)
      .mockRejectedValueOnce(new Error("Not a valid Workflow Action"));
    const hook = await renderHook(() => useSubmitPosCheckout());
    let result: Awaited<ReturnType<typeof hook.result.current.submit>> = null;

    await act(async () => {
      result = await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [{ ...item, qty: 3 }],
        orderType: "Order",
        payments: [],
        posProfile: "POS-001",
        sourceInvoice: { doctype: "Sales Order", name: savedOrder.name },
        workflowAction: "Send for Payment Confirmation",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledTimes(2);
    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      1,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.update_invoice_from_cart",
      expect.objectContaining({
        invoice_doctype: "Sales Order",
        invoice_name: savedOrder.name,
        items: '[{"item_code":"ITEM-001","qty":3,"uom":"Nos"}]',
      }),
    );
    expect(mockPostVunaMethod).toHaveBeenNthCalledWith(
      2,
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.checkout_invoice",
      expect.objectContaining({
        invoice_doctype: "Sales Order",
        invoice_name: savedOrder.name,
      }),
    );
    expect(result).toEqual(savedOrder);
    expect(hook.result.current.workflowError).toBeNull();
  });

  it("sends credit-only fields only when the cashier enables a credit sale", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-0002",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        dueDate: "2026-09-30",
        isCreditSale: true,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 40, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({
        due_date: "2026-09-30",
        is_credit_sale: true,
      }),
    );
  });

  it("preserves the selected price list through preview and final submission", async () => {
    mockPreviewVunaMethod.mockResolvedValue({
      totals: { grand_total: 180, net_total: 180 },
    });
    const preview = await renderHook(() =>
      usePosCheckoutPreview({
        customer: "CUST-001",
        items: [item],
        posProfile: "POS-001",
        priceList: "Wholesale",
      }),
    );
    await waitFor(() =>
      expect(preview.result.current.data?.totals.grand_total).toBe(180),
    );
    expect(mockPreviewVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.preview_invoice",
      expect.objectContaining({ price_list: "Wholesale" }),
      expect.any(AbortSignal),
    );

    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-PRICE-001",
    });
    const submit = await renderHook(() => useSubmitPosCheckout());
    await act(async () => {
      await submit.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 180, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        priceList: "Wholesale",
      });
    });
    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({ price_list: "Wholesale" }),
    );
  });

  it("submits only server-validated loyalty points with an Invoice", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-0004",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        loyaltyPoints: 10,
        orderType: "Invoice",
        payments: [{ amount: 270, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({ loyalty_points: 10 }),
    );
  });

  it.each([["  A123456789Z  ","A123456789Z"],["",""]])("preserves the receipt-only Tax ID decision %s", async (value,expected) => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-0005",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-WALKIN",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        taxId: value,
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({ tax_id: expected }),
    );
  });

  it("submits only the selected permitted shipping address name", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-SHIP-001",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        shippingAddressName: "  ADDR-001  ",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({ shipping_address_name: "ADDR-001" }),
    );
  });

  it("preserves the configured delivery-rate override in the final server submission", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-DELIVERY-001",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [
          ...[item],
          {
            allow_negative_stock: false,
            available_qty: null,
            is_stock_item: false,
            item_code: "DELIVERY",
            item_name: "Delivery charge",
            pricing_override: { type: "rate", value: 50 },
            qty: 1,
            rate: 50,
            uom: "Nos",
          },
        ],
        orderType: "Invoice",
        payments: [{ amount: 340, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({
        items:
          '[{"item_code":"ITEM-001","qty":2,"uom":"Nos"},{"item_code":"DELIVERY","pricing_override":{"type":"rate","value":50},"qty":1,"uom":"Nos"}]',
      }),
    );
  });

  it("submits the active server-issued salesperson session with the checkout", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-PIN-001",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [{ amount: 290, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
        salesperson: "SP-001",
        salespersonToken: "server-issued-token",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({
        salesperson: "SP-001",
        salesperson_token: "server-issued-token",
      }),
    );
  });

  it("serializes manual payment transaction references for invoice checkout", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-0003",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        customer: "CUST-001",
        isCreditSale: false,
        items: [item],
        orderType: "Invoice",
        payments: [
          {
            amount: 290,
            mode_of_payment: "Bank transfer",
            reference_date: "2026-09-08",
            reference_no: "RCP-001",
          },
        ],
        posProfile: "POS-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_invoice",
      expect.objectContaining({
        payments:
          '[{"amount":290,"mode_of_payment":"Bank transfer","reference_date":"2026-09-08","reference_no":"RCP-001"}]',
      }),
    );
  });

  it("uses the sales-order endpoint with a delivery date and without invoice-only fields", async () => {
    mockPostVunaMethod.mockResolvedValue({
      doctype: "Sales Order",
      name: "SAL-ORD-0001",
    });
    const hook = await renderHook(() => useSubmitPosCheckout());

    await act(async () => {
      await hook.result.current.submit({
        deliveryDate: "2026-09-30",
        isCreditSale: false,
        items: [item],
        orderType: "Order",
        payments: [{ amount: 40, mode_of_payment: "Cash" }],
        posProfile: "POS-001",
      });
    });

    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_sales_order",
      expect.objectContaining({
        delivery_date: "2026-09-30",
        payments: '[{"amount":40,"mode_of_payment":"Cash"}]',
      }),
    );
    expect(mockPostVunaMethod).toHaveBeenCalledWith(
      "https://vuna.example.com",
      "sid-1",
      "vunapos.api.sales.create_and_submit_sales_order",
      expect.not.objectContaining({
        due_date: expect.anything(),
        is_credit_sale: expect.anything(),
      }),
    );
  });
});
