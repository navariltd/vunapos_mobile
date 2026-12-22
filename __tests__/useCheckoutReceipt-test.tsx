import { act, cleanup, renderHook } from "@testing-library/react-native";
import { useCheckoutReceipt } from "@/features/pos/hooks/useCheckoutReceipt";
import { printSaleReceipt } from "@/features/pos/saleReceipt";
import { getVunaMethod } from "@/services/frappeClient";
import type { PosCheckoutResult } from "@/features/pos/types";
const mockWarning = jest.fn();
jest.mock("@/components/feedback/ToastProvider", () => ({ useToast: () => ({ warning: mockWarning }) }));
jest.mock("@/features/auth/AppSessionProvider", () => ({ useAppSession: () => ({ companyUrl: "https://qa.local", sessionId: "sid" }) }));
jest.mock("@/features/pos/saleReceipt", () => ({ printSaleReceipt: jest.fn() }));
jest.mock("@/services/frappeClient", () => ({ getVunaMethod: jest.fn() }));
const result = { doctype: "Sales Invoice", name: "INV-1", docstatus: 1 } as PosCheckoutResult;
beforeEach(() => { jest.clearAllMocks(); jest.mocked(printSaleReceipt).mockResolvedValue("accepted"); });
afterEach(async () => cleanup());
it("prints a submitted invoice once and passes its print format", async () => {
  const hook = await renderHook(() => useCheckoutReceipt("Till", "Thermal"));
  await act(async () => { await hook.result.current(result); await hook.result.current(result); });
  expect(printSaleReceipt).toHaveBeenCalledTimes(1);
  expect(printSaleReceipt).toHaveBeenCalledWith("https://qa.local", "sid", expect.objectContaining({ printFormat: "Thermal" }), expect.objectContaining({ automatic: true }));
});
it("waits for authoritative submission before printing queued invoices", async () => {
  jest.mocked(getVunaMethod).mockResolvedValue({ docstatus: 1 });
  const hook = await renderHook(() => useCheckoutReceipt("Till"));
  await act(async () => hook.result.current({ ...result, docstatus: 0, queue_status: "Queued" }));
  expect(getVunaMethod).toHaveBeenCalled(); expect(printSaleReceipt).toHaveBeenCalledTimes(1);
});
it("does not print drafts, failed workflow actions, orders or failed queues", async () => {
  const hook = await renderHook(() => useCheckoutReceipt("Till"));
  await act(async () => {
    await hook.result.current({ ...result, docstatus: 0 });
    await hook.result.current({ ...result, doctype: "Sales Order" });
    await hook.result.current({ ...result, workflowActionError: "Denied" });
    jest.mocked(getVunaMethod).mockResolvedValue({ docstatus: 0, queue_status: "Failed" });
    await hook.result.current({ ...result, docstatus: 0, queue_status: "Queued" });
  });
  expect(printSaleReceipt).not.toHaveBeenCalled(); expect(mockWarning).toHaveBeenCalledTimes(1);
});
it("reports print errors without retrying or rejecting checkout completion", async () => {
  jest.mocked(printSaleReceipt).mockRejectedValueOnce(new Error("Printer out of paper"));
  const hook = await renderHook(() => useCheckoutReceipt("Till"));
  await act(async () => { await hook.result.current(result); await hook.result.current(result); });
  expect(printSaleReceipt).toHaveBeenCalledTimes(1); expect(mockWarning).toHaveBeenCalledTimes(1);
});
it("does not print when the checkout owner unmounts while submission is pending", async () => {
  let complete!: (value: unknown) => void;
  jest.mocked(getVunaMethod).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const hook = await renderHook(() => useCheckoutReceipt("Till"));
  const pending = hook.result.current({ ...result, docstatus: 0, queue_status: "Queued" });
  await hook.unmount();
  complete({ docstatus: 1 });
  await pending;
  expect(printSaleReceipt).not.toHaveBeenCalled();
  expect(mockWarning).not.toHaveBeenCalled();
});
it("ignores duplicate checkout callbacks while submission is pending", async () => {
  let complete!: (value: unknown) => void;
  jest.mocked(getVunaMethod).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const hook = await renderHook(() => useCheckoutReceipt("Till"));
  const queued = { ...result, docstatus: 0, queue_status: "Queued" } as PosCheckoutResult;
  const pending = hook.result.current(queued);
  await hook.result.current(queued);
  expect(getVunaMethod).toHaveBeenCalledTimes(1);
  complete({ docstatus: 1 });
  await pending;
  expect(printSaleReceipt).toHaveBeenCalledTimes(1);
});
