import { fireEvent, render } from "@testing-library/react-native";
import { NavigationDrawer, NavigationMenuButton, NavigationProvider } from "@/features/shell/components/NavigationMenu";
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
let mockProfile = "Ruiru Depot";
jest.mock("@/sync/PosBootstrapSnapshot", () => ({useRootPosBootstrapSnapshot: () => ({data:{pos_profile:{name:mockProfile}}})}));
it("shows the active profile and updates it without reopening the drawer", async () => {
  const tree = () => <NavigationProvider><NavigationMenuButton /><NavigationDrawer>{() => null}</NavigationDrawer></NavigationProvider>;
  const ui = await render(tree());
  await fireEvent.press(ui.getByLabelText("Open navigation menu"));
  expect(ui.getByRole("header").props.children).toBe("Ruiru Depot");
  mockProfile = "A long restaurant POS Profile name";
  await ui.rerender(tree());
  expect(ui.getByRole("header").props.children).toBe(mockProfile);
  await fireEvent.press(ui.getByLabelText("Close navigation menu"));
  expect(ui.queryByRole("header")).toBeNull();
});
