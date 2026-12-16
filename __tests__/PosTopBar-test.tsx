import { fireEvent, render } from "@testing-library/react-native";
import { useWindowDimensions } from "react-native";
import { PosTopBar } from "@/features/pos/components/PosTopBar";

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 360, height: 800, scale: 1, fontScale: 1 })),
}));

jest.mock("@/features/auth/AppSessionProvider", () => ({ useAppSession: () => ({}) }));
jest.mock("@/theme/AppearanceProvider", () => ({ useAppearance: () => ({ palette: {} }) }));
jest.mock("@/components/brand/BrandMark", () => ({ BrandMark: () => null }));
jest.mock("@/features/shell/components/NavigationMenu", () => ({ NavigationMenuButton: () => null }));
jest.mock("@/features/shell/components/WorkspaceSettingsSheet", () => ({ WorkspaceSettingsSheet: () => null }));
jest.mock("react-native-paper", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View, Text } = require("react-native");
  const Menu = ({ anchor, visible, children }: { anchor: React.ReactNode; visible: boolean; children: React.ReactNode }) => <View>{anchor}{visible ? children : null}</View>;
  Menu.Item = function MockMenuItem({ title, onPress }: { title: string; onPress: () => void }) { return <Text onPress={onPress}>{title}</Text>; };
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

it("hides the switcher outside selling without changing the selected order type", async () => {
  const change = jest.fn();
  const props = { showMenu: true, settingsVisible: false, setSettingsVisible: jest.fn(),
    orderType: "Order" as const, onOrderTypeChange: change, onLocalDataCleared: jest.fn() };
  const screen = await render(<PosTopBar {...props} showOrderType={false} />);
  expect(screen.queryByLabelText("Order type: Order")).toBeNull();
  expect(screen.getByLabelText("Open user profile")).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
  await screen.rerender(<PosTopBar {...props} showOrderType />);
  expect(screen.getByLabelText("Order type: Order")).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
});

it("opens held invoices from the header without changing the order type", async () => {
  const held = jest.fn(), change = jest.fn();
  const screen = await render(<PosTopBar showMenu settingsVisible={false} setSettingsVisible={jest.fn()}
    heldCount={3} onOpenHeld={held} orderType="Invoice" onOrderTypeChange={change} onLocalDataCleared={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText("Held invoices: 3"));
  expect(held).toHaveBeenCalledTimes(1);
  expect(change).not.toHaveBeenCalled();
});

it("hides the logo on phones and retains it on wider screens", async () => {
  const dimensions = jest.mocked(useWindowDimensions);
  const props = { showMenu: true, settingsVisible: false, setSettingsVisible: jest.fn(),
    orderType: "Invoice" as const, onOrderTypeChange: jest.fn(), onLocalDataCleared: jest.fn() };
  try {
    dimensions.mockReturnValue({ width: 360, height: 800, scale: 1, fontScale: 1 });
    const screen = await render(<PosTopBar {...props} />);
    expect(screen.queryByLabelText("VunaPOS")).toBeNull();
    expect(screen.getByLabelText("Order type: Invoice")).toBeTruthy();
    dimensions.mockReturnValue({ width: 800, height: 1024, scale: 1, fontScale: 1 });
    await screen.rerender(<PosTopBar {...props} />);
    expect(screen.getByLabelText("VunaPOS")).toBeTruthy();
  } finally {
    dimensions.mockReturnValue({ width: 360, height: 800, scale: 1, fontScale: 1 });
  }
});
