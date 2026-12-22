import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { previewPreparationStop, stopPreparation } from "@/features/restaurant/api/restaurantApi";
import { RestaurantApiError } from "@/features/restaurant/api/restaurantClient";
import { PreparationStop } from "@/features/restaurant/components/PreparationStop";
import { stopPayload, type StopQuote, type StopForm } from "@/features/restaurant/logic/preparationStop";

const mockStorage = new Map<string,string>();
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), isLoaded: () => true }));
jest.mock("expo-sqlite/kv-store", () => ({
  getItemSync: (key: string) => mockStorage.get(key) ?? null,
  setItemSync: (key: string, val: string) => mockStorage.set(key,val),
  removeItemSync: (key: string) => mockStorage.delete(key),
}));
const mockContext = { connection: { companyUrl: "site", sessionId: "sid" }, posProfile: "Till" };
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({ useRestaurant: () => mockContext }));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({ previewPreparationStop: jest.fn(), stopPreparation: jest.fn() }));
const quote: StopQuote = { ticket: "K1", fingerprint: "review1", lines: [
  { line_id: "p", item_name: "Pizza", qty: 2, ready_qty: 1, uom: "Nos", materials: [] },
] };
const form: StopForm = { lines: ["p"], usage: {}, reason: "Oven failure", charge: "Remove charge" };
const stop = jest.mocked(stopPreparation);
beforeEach(() => { mockStorage.clear(); jest.resetAllMocks(); jest.mocked(previewPreparationStop).mockResolvedValue(quote); });
const element = (allowed = true) => <PreparationStop ticket="K1" user="manager" allowed={allowed} onChanged={jest.fn()} />;
async function submit() {
  await fireEvent.press(screen.getByText("Stop preparation"));
  await fireEvent.press(await screen.findByLabelText("Stop unfinished Pizza"));
  await fireEvent.press(screen.getByLabelText("Remove charge"));
  await fireEvent.changeText(screen.getByLabelText("Reason for stopping"), "Oven failure");
  await fireEvent.press(screen.getByText("Confirm stop"));
}
it("shows local selection, outcome and reason errors without journaling or stopping", async () => {
  await render(element());
  await fireEvent.press(screen.getByText("Stop preparation"));
  await screen.findByLabelText("Stop unfinished Pizza");
  await fireEvent.press(screen.getByText("Confirm stop"));
  expect(screen.getByText("Select the dishes to stop.")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Stop unfinished Pizza"));
  expect(screen.getByText("Choose what happens to the charge.")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Remove charge"));
  expect(screen.getByText("Enter a reason of up to 500 characters.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Reason for stopping"), "Oven failure");
  expect(screen.queryByText("Enter a reason of up to 500 characters.")).toBeNull();
  expect(stop).not.toHaveBeenCalled();
  expect(mockStorage.size).toBe(0);
});
it("requires explicit usage for each selected material and valid charge configuration", () => {
  const q = { ...quote, lines: [{ ...quote.lines[0], materials: [
    { id: "flour", item_name: "Flour", kind: "Store", warehouse: "Bakery", max_qty: 2, uom: "Kg" },
  ] }] };
  for (const flour of ["", "-1", "3", "1x"]) expect(() => stopPayload(q, { ...form, usage: { flour } })).toThrow(/Enter 0/);
  expect(() => stopPayload(q, { ...form, usage: { flour: "1" } })).toThrow(/Waste Expense/);
  expect(stopPayload(q, { ...form, usage: { flour: "0" } }).used).toEqual({ flour: 0 });
  expect(() => stopPayload(quote, { ...form, charge: "Keep charge" })).toThrow(/Cancellation Charge Item/);
});
it("recovers an uncertain stop even if the server no longer offers the action", async () => {
  stop.mockRejectedValueOnce(new Error("Offline"));
  const first = await render(element());
  await submit();
  await screen.findByText("Retry original stop");
  await first.unmount();
  await render(element(false));
  await fireEvent.press(screen.getByText("Review preparation stop"));
  await fireEvent.press(screen.getByText("Retry original stop"));
  await waitFor(() => expect(mockStorage.size).toBe(0));
  expect(stop.mock.calls[1]).toEqual(stop.mock.calls[0]);
});
it("requires another review after kitchen progress changes", async () => {
  stop.mockRejectedValueOnce(new RestaurantApiError("Food already ready", { code: "STOP_REVIEW_CHANGED" }));
  await render(element()); await submit();
  await screen.findByText("Review latest preparation");
  expect(mockStorage.size).toBe(0);
  expect(screen.queryByText("Confirm stop")).toBeNull();
});
it("does not offer stop to staff without permission", async () => {
  await render(element(false)); expect(screen.queryByText("Stop preparation")).toBeNull();
});
