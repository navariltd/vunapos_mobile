import { render } from "@testing-library/react-native";
import { PreparationSheet } from "@/features/restaurant/components/KitchenVisibility";
import { getItemsToPrepare } from "@/features/restaurant/api/restaurantApi";

jest.mock("expo-router", () => ({ useIsFocused: () => true }));
jest.mock("@/features/restaurant/components/Sheet", () => ({ Sheet: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant: () => ({ connection: { sessionId: "sid" }, posProfile: "Till" }),
}));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({ getItemsToPrepare: jest.fn() }));

it("shows the selected station's quantity, UOM and partial coverage warning", async () => {
  jest.mocked(getItemsToPrepare).mockResolvedValueOnce({ partial: true, items: [
    { item_code: "P", item_name: "Pizza", uom: "Portions", remaining: 2 },
  ] });
  const screen = await render(<PreparationSheet station="KS-1" label="Kitchen" onClose={() => {}} />);
  expect(await screen.findByText("2 Portions")).toBeTruthy();
  expect(screen.getByText(/Partial totals/)).toBeTruthy();
  expect(getItemsToPrepare).toHaveBeenCalledWith({ sessionId: "sid" }, "Till", "KS-1");
});

it("distinguishes an empty permitted board from a failed request", async () => {
  jest.mocked(getItemsToPrepare).mockResolvedValueOnce({ partial: false, items: [] });
  const screen = await render(<PreparationSheet station={null} label="All stations" onClose={() => {}} />);
  expect(await screen.findByText("No items waiting for preparation.")).toBeTruthy();
  expect(screen.queryByText(/Partial totals/)).toBeNull();
});
