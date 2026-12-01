import { act, renderHook } from "@testing-library/react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { renderSessionBill } from "@/features/restaurant/api/restaurantApi";
import { RestaurantApiError } from "@/features/restaurant/api/restaurantClient";
import { useReceipt } from "@/features/restaurant/hooks/useReceipt";

jest.mock("expo-print", () => ({ printAsync: jest.fn(), printToFileAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({ renderSessionBill: jest.fn() }));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant: () => ({ connection: {}, profile: {}, posProfile: "Cafe" }),
}));

describe("unpaid visit bill", () => {
  beforeEach(() => jest.clearAllMocks());

  it("shares the server-rendered bill as a PDF without checkout", async () => {
    jest.mocked(renderSessionBill).mockResolvedValue({ html: "<p>Guest bill</p>" });
    jest.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    jest.mocked(Print.printToFileAsync).mockResolvedValue({ uri: "file:///bill.pdf", numberOfPages: 1 });
    const { result } = await renderHook(useReceipt);
    await act(async () => { await result.current.unpaidBill("Visit 1", "review", "share", jest.fn()); });
    expect(renderSessionBill).toHaveBeenCalledWith({}, { session: "Visit 1", fingerprint: "review", pos_profile: "Cafe" });
    expect(Print.printToFileAsync).toHaveBeenCalledWith({ html: "<p>Guest bill</p>" });
    expect(Sharing.shareAsync).toHaveBeenCalledWith("file:///bill.pdf", expect.objectContaining({ mimeType: "application/pdf" }));
  });

  it("refreshes a changed bill and waits for another review before printing", async () => {
    jest.mocked(renderSessionBill).mockRejectedValueOnce(new RestaurantApiError("Review the changed bill.", { code: "SESSION_BILL_CHANGED" }));
    const refresh = jest.fn();
    const { result } = await renderHook(useReceipt);
    await act(async () => { await result.current.unpaidBill("Visit 1", "old", "print", refresh); });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(Print.printAsync).not.toHaveBeenCalled();
    expect(result.current.error).toBe("Review the changed bill.");
  });
});
