import { cleanup, fireEvent, render } from "@testing-library/react-native";

jest.mock("react-native-paper", () => ({
  Text: require("react-native").Text,
  List: {Item: ({title,onPress}: {title:string;onPress:()=>void}) => {
    const Text = require("react-native").Text;
    return <Text accessibilityRole="button" onPress={onPress}>{title}</Text>;
  }},
}));
jest.mock("@/features/restaurant/components/Sheet", () => ({Sheet: ({children}: React.PropsWithChildren) => children}));

jest.mock("@/theme/AppearanceProvider", () => ({
  useAppearance: () => ({
    palette: {
      border: "#c7c7c7",
      onPrimary: "#ffffff",
      onSurfaceMuted: "#525252",
      primary: "#16794c",
      surface: "#ffffff",
    },
  }),
}));

import { PosBottomNavigation } from "@/features/pos/components/PosBottomNavigation";

describe("PosBottomNavigation", () => {
  const onTabChange = jest.fn();

  beforeEach(() => jest.clearAllMocks());
  afterEach(async () => cleanup());

  it("keeps Payments unavailable when customer payments are disabled", async () => {
    const screen = await render(
      <PosBottomNavigation
        activeTab="Home"
        onTabChange={onTabChange}
        paymentsEnabled={false}
      />,
    );

    expect(screen.queryByLabelText("Payments")).toBeNull();
  });

  it("opens Payments when customer payments are enabled", async () => {
    const screen = await render(
      <PosBottomNavigation
        activeTab="Home"
        onTabChange={onTabChange}
        paymentsEnabled
      />,
    );

    expect(screen.getAllByLabelText(/^(Home|Sales|Payments|More|Close Shift)$/)
      .map(item => item.props.accessibilityLabel)).toEqual(["Home", "Sales", "Payments", "More", "Close Shift"]);
    await fireEvent.press(screen.getByRole("tab", { name: "Payments" }));

    expect(onTabChange).toHaveBeenCalledWith("Payments");
  });

  it("labels the invoice history tab as Sales", async () => {
    const screen = await render(
      <PosBottomNavigation activeTab="Home" onTabChange={onTabChange} />,
    );

    await fireEvent.press(screen.getByRole("tab", { name: "Sales" }));

    expect(onTabChange).toHaveBeenCalledWith("Invoices");
    expect(screen.queryByRole("tab", { name: "Invoices" })).toBeNull();
  });

  it("opens Close Shift", async () => {
    const screen = await render(
      <PosBottomNavigation
        activeTab="Home"
        onTabChange={onTabChange}
        paymentsEnabled={false}
      />,
    );

    await fireEvent.press(screen.getByRole("tab", { name: "Close Shift" }));

    expect(onTabChange).toHaveBeenCalledWith("Close Shift");
  });

  it("keeps Customers unavailable until customer management is enabled", async () => {
    const screen = await render(
      <PosBottomNavigation
        activeTab="Home"
        customersEnabled={false}
        onTabChange={onTabChange}
      />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByText("Customers")).toBeNull();
  });

  it("opens Customers when customer management is enabled", async () => {
    const screen = await render(
      <PosBottomNavigation
        activeTab="Home"
        customersEnabled
        onTabChange={onTabChange}
      />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "More" }));
    await fireEvent.press(screen.getByText("Customers"));

    expect(onTabChange).toHaveBeenCalledWith("Customers");
  });
});
