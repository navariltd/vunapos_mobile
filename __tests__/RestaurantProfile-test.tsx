import { fireEvent, render } from "@testing-library/react-native";
import { RestaurantMoreScreen } from "@/features/restaurant/screens/RestaurantMoreScreen";
const mockSignOut = jest.fn().mockResolvedValue(undefined);
const mockPreference = jest.fn();
jest.mock("@/features/auth/AppSessionProvider", () => ({ useAppSession: () => ({ signOut: mockSignOut }) }));
jest.mock("@/features/restaurant/hooks/useSignedInUser", () => ({ useSignedInUser: () => "chef@example.test" }));
jest.mock("@/features/restaurant/hooks/useNow", () => ({ useNow: () => Date.now() }));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({ useRestaurant: () => ({
  needsShift: false, shiftReady: false, shift: null, roles: ["Kitchen User"], posProfile: "Kitchen",
  settings: { restaurant_name: "QA Restaurant", branch: "A long branch name that should wrap" },
}) }));
jest.mock("@/theme/AppearanceProvider", () => ({ useAppearance: () => ({ appearance: "dark", preference: "system", setPreference: mockPreference }) }));
it("keeps kitchen context and sign-out confirmation with shared appearance choices", async () => {
  const ui = await render(<RestaurantMoreScreen />);
  expect(ui.queryByText("A long branch name that should wrap")).toBeNull();
  await fireEvent.press(ui.getByLabelText("POS configuration"));
  expect(ui.getByText("QA Restaurant")).toBeTruthy();
  expect(ui.getByText("A long branch name that should wrap")).toBeTruthy();
  expect(ui.getByText("Kitchen staff work without a shift")).toBeTruthy();
  await fireEvent.press(ui.getByRole("radio", { name: "Auto" }));
  expect(mockPreference).toHaveBeenCalledWith("system");
  await fireEvent.press(ui.getByLabelText("Sign out"));
  expect(mockSignOut).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByLabelText("Cancel signing out"));
  expect(ui.queryByText("Sign out?")).toBeNull();
});
