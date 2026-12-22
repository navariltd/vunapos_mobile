jest.mock("expo-modules-core", () => ({ ...jest.requireActual("expo-modules-core"), requireOptionalNativeModule: jest.fn() }));
jest.mock("expo-print", () => ({ printAsync: jest.fn() }));
import { requireOptionalNativeModule } from "expo-modules-core";
import { printAsync } from "expo-print";
import { printReceipt } from "@/features/printing/receiptPrinter";

const native = { capabilities: jest.fn(), printPdf: jest.fn() };
const content = { html: jest.fn(), pdf: jest.fn() };
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireOptionalNativeModule).mockReturnValue(native);
  native.capabilities.mockResolvedValue({ adapter: "ciontek-pos-service", width: 384, status: 0 });
  native.printPdf.mockResolvedValue({ accepted: true });
  content.pdf.mockResolvedValue("pdf"); content.html.mockResolvedValue("<p>Receipt</p>");
});
it("uses detected built-in hardware without opening Android printing", async () => {
  expect(await printReceipt(content, { automatic: true })).toBe("accepted");
  expect(native.printPdf).toHaveBeenCalledWith("pdf");
  expect(printAsync).not.toHaveBeenCalled(); expect(content.html).not.toHaveBeenCalled();
});
it("offers the system transport for an explicit print on unsupported hardware", async () => {
  native.capabilities.mockResolvedValue(null);
  expect(await printReceipt(content)).toBe("dialog");
  expect(printAsync).toHaveBeenCalledWith({ html: "<p>Receipt</p>" });
});
it("never launches an unsolicited system dialog for automatic printing", async () => {
  native.capabilities.mockResolvedValue(null);
  await expect(printReceipt(content, { automatic: true })).rejects.toThrow("No supported");
  expect(printAsync).not.toHaveBeenCalled(); expect(content.pdf).not.toHaveBeenCalled();
});
it("does not fall back or retry after uncertain delivery", async () => {
  native.printPdf.mockRejectedValueOnce(new Error("Paper out"));
  await expect(printReceipt(content)).rejects.toThrow("Paper out");
  expect(native.printPdf).toHaveBeenCalledTimes(1); expect(printAsync).not.toHaveBeenCalled();
});
it("rejects concurrent jobs and releases its lock after completion", async () => {
  let resolve!: (value: string) => void;
  content.pdf.mockReturnValueOnce(new Promise<string>(r => { resolve = r; }));
  const first = printReceipt(content);
  await Promise.resolve();
  await expect(printReceipt(content)).rejects.toThrow("already printing");
  resolve("pdf"); await first;
  await expect(printReceipt(content)).resolves.toBe("accepted");
});
it("does not print after the authenticated scope is invalidated", async () => {
  let active = true;
  content.pdf.mockImplementationOnce(async () => { active = false; return "pdf"; });
  expect(await printReceipt(content, { active: () => active })).toBe("cancelled");
  expect(native.printPdf).not.toHaveBeenCalled();
});
