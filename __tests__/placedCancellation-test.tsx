import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { PlacedCancellationSheet } from "@/features/restaurant/components/PlacedCancellationSheet";
import { cancelOrderItems, previewItemCancellation, verifyManagerPin } from "@/features/restaurant/api/restaurantApi";
import { RestaurantApiError } from "@/features/restaurant/api/restaurantClient";
import { selection } from "@/features/restaurant/logic/placedCancellation";
import { cancellationJournal } from "@/features/restaurant/state/cancellationJournal";

const mockStorage = new Map<string, string>();
jest.mock("expo-sqlite/kv-store", () => ({
  getItemSync: (k: string) => mockStorage.get(k) ?? null,
  setItemSync: (k: string, v: string) => mockStorage.set(k, v),
  removeItemSync: (k: string) => mockStorage.delete(k),
}));
jest.mock("@/features/restaurant/components/Sheet", () => ({
  Sheet: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => <>{children}{footer}</>,
}));
const mockContext = { connection: { companyUrl: "site", sessionId: "sid" }, shift: { cashier: "worker" }, posProfile: "Till" };
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({ useRestaurant: () => mockContext }));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({ previewItemCancellation: jest.fn(), cancelOrderItems: jest.fn(), verifyManagerPin: jest.fn() }));
jest.mock("@/features/pos/components/PosCartLayout", () => ({ PosCartBody: ({ children }: { children: React.ReactNode }) => children }));
const quote = { order: "SO1", fingerprint: "v1", pos_profile: "Waiter", requires_manager_pin: false,
  lines: [{ line_id: "l1", item_name: "Pizza", uom: "Nos", qty: 4, max_cancel_qty: 2 }] };
const review = jest.mocked(previewItemCancellation);
const cancel = jest.mocked(cancelOrderItems);
const journal = cancellationJournal("site", "worker", "Till", "SO1");
beforeEach(() => { jest.resetAllMocks(); mockStorage.clear(); review.mockResolvedValue(quote); });
async function open(onApplied = jest.fn()) {
  const view = await render(<PlacedCancellationSheet order="SO1" onClose={jest.fn()} onApplied={onApplied} />);
  await screen.findByLabelText(/Cancel quantity for Pizza/);
  return view;
}
async function fill() {
  await fireEvent.changeText(screen.getByLabelText(/Cancel quantity for Pizza/), "1");
  await fireEvent.changeText(screen.getByLabelText("Reason for cancellation"), "Guest changed order");
  await fireEvent.press(screen.getByText("Confirm cancellation"));
}
it("rejects quantities beyond the server limit and unknown line IDs", () => {
  expect(selection(quote, { l1: "3" })).toBeNull();
  expect(selection(quote, { l1: "-1" })).toBeNull();
  expect(selection(quote, { other: "1" })).toBeNull();
  expect(selection(quote, { l1: "2" })).toEqual({ l1: 2 });
});
it("shows quantity and missing reason feedback without requesting cancellation or approval", async () => {
  await open();
  await fireEvent.changeText(screen.getByLabelText(/Cancel quantity for Pizza/), "3");
  expect(screen.getByText("Enter a quantity from 0 to 2.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(/Cancel quantity for Pizza/), "1");
  expect(screen.queryByText("Enter a quantity from 0 to 2.")).toBeNull();
  await fireEvent.press(screen.getByText("Confirm cancellation"));
  expect(screen.getByText("Enter a reason for cancellation.")).toBeTruthy();
  expect(cancel).not.toHaveBeenCalled();
  expect(verifyManagerPin).not.toHaveBeenCalled();
  expect(journal.exists()).toBe(false);
  await fireEvent.changeText(screen.getByLabelText("Reason for cancellation"), "Wrong dish");
  expect(screen.queryByText("Enter a reason for cancellation.")).toBeNull();
});
it("recovers the unchanged request after reopening, scoped to the original user", async () => {
  cancel.mockRejectedValueOnce(new RestaurantApiError("Disconnected", { isConnection: true }));
  const view = await open();
  await fill();
  await screen.findByText("Retry original cancellation");
  expect(cancellationJournal("site", "someone-else", "Till", "SO1").exists()).toBe(false);
  const original = journal.read()!.command;
  await view.unmount();
  const applied = jest.fn();
  await open(applied);
  await fireEvent.press(screen.getByText("Retry original cancellation"));
  await waitFor(() => expect(applied).toHaveBeenCalled());
  expect(cancel.mock.calls.map(call => call[1])).toEqual([original, original]);
  expect(review).toHaveBeenCalledTimes(1);
  expect(journal.exists()).toBe(false);
});
it("requires a fresh review when another terminal has changed the order", async () => {
  cancel.mockRejectedValueOnce(new RestaurantApiError("Order changed", { code: "CANCELLATION_CHANGED" }));
  await open(); await fill();
  await screen.findByText("Review latest quantities");
  expect(journal.exists()).toBe(false);
  expect(screen.queryByText("Retry original cancellation")).toBeNull();
});
it("uses the placing profile's manager approval and never journals the token", async () => {
  review.mockResolvedValue({ ...quote, requires_manager_pin: true });
  jest.mocked(verifyManagerPin).mockResolvedValue({ token: "one-use-token" });
  cancel.mockRejectedValueOnce(new Error("No response"));
  await open(); await fill();
  expect(cancel).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("Manager PIN"), "1234");
  await fireEvent.press(screen.getByText("Approve"));
  await screen.findByText("Retry original cancellation");
  expect(verifyManagerPin).toHaveBeenCalledWith(mockContext.connection, { action: "order_cancel", pin: "1234", pos_profile: "Waiter" });
  expect(cancel.mock.calls[0][2]).toBe("one-use-token");
  expect(JSON.stringify(journal.read())).not.toContain("one-use-token");
});
