import { fireEvent, render } from "@testing-library/react-native";
import { PosTopBar } from "@/features/pos/components/PosTopBar";

jest.mock("@/features/auth/AppSessionProvider", () => ({ useAppSession: () => ({}) }));
jest.mock("@/theme/AppearanceProvider", () => ({ useAppearance: () => ({ palette: {} }) }));
jest.mock("@/components/brand/BrandMark", () => ({ BrandMark: () => null }));
jest.mock("@/features/shell/components/NavigationMenu", () => ({ NavigationMenuButton: () => null }));
jest.mock("@/features/shell/components/WorkspaceSettingsSheet", () => ({ WorkspaceSettingsSheet: () => null }));
jest.mock("react-native-paper", () => {
  const { View, Text } = require("react-native");
  const Menu = ({ anchor, visible, children }: { anchor: React.ReactNode; visible: boolean; children: React.ReactNode }) => <View>{anchor}{visible ? children : null}</View>;
  Menu.Item = ({ title, onPress }: { title: string; onPress: () => void }) => <Text onPress={onPress}>{title}</Text>;
  return { Menu };
});

it("opens the existing profile and changes order type from the header", async () => {
  const settings = jest.fn();
  const change = jest.fn();
  const screen = await render(<PosTopBar showMenu settingsVisible={false} setSettingsVisible={settings}
    orderType="Invoice" onOrderTypeChange={change} onLocalDataCleared={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText("Open user profile"));
  expect(settings).toHaveBeenCalledWith(true);
  await fireEvent.press(screen.getByLabelText("Order type: Invoice"));
  await fireEvent.press(screen.getByText("Order"));
  expect(change).toHaveBeenCalledWith("Order");
});

it("respects profiles that disallow changing order type", async () => {
  const screen = await render(<PosTopBar showMenu settingsVisible={false} setSettingsVisible={jest.fn()}
    orderType="Invoice" allowOrderTypeChange={false} onOrderTypeChange={jest.fn()} onLocalDataCleared={jest.fn()} />);
  expect(screen.getByLabelText("Order type: Invoice")).toBeDisabled();
  expect(screen.queryByText("Order")).toBeNull();
});
