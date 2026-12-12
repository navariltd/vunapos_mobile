import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { PaperProvider } from "react-native-paper";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { RestaurantTabBar } from "@/features/restaurant/components/RestaurantTabBar";
import { visibleRestaurantTabs } from "@/features/restaurant/navigation";

jest.mock("expo-router", () => ({ router: { navigate: jest.fn() } }));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant: () => ({ kitchenOnly: false, canTakePayment: false, profile: { allow_customer_management: true } }),
}));

it("keeps the current destination until the user chooses a drawer item", async () => {
  const tabs = visibleRestaurantTabs(false);
  const navigate = jest.fn();
  const props = {
    state: { index: 1, routes: tabs.map(name => ({ key: name, name })) },
    navigation: { navigate, emit: jest.fn() },
  } as unknown as BottomTabBarProps;
  await render(<PaperProvider><RestaurantTabBar {...props} visible={tabs} /></PaperProvider>);
  expect(screen.getByRole("tab", { name: "Close Shift" })).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "More" }));
  expect(screen.getByText("Sales history")).toBeTruthy();
  expect(screen.queryByText("Payments")).toBeNull();
  await fireEvent.press(screen.getAllByLabelText("Close")[0]);
  expect(screen.queryByText("Sales history")).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
  expect(router.navigate).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole("button", { name: "More" }));
  await fireEvent.press(screen.getByText("Customers"));
  expect(router.navigate).toHaveBeenCalledWith("/(restaurant)/more/customers");
});
