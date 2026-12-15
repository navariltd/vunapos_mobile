jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
import { NavigationMenuButton, NavigationProvider } from "@/features/shell/components/NavigationMenu";
import { Dimensions } from "react-native";
import { act, cleanup, fireEvent, render as renderComponent } from "@testing-library/react-native";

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

import { PosBottomNavigation, WorkspaceBottomBar } from "@/features/pos/components/PosBottomNavigation";

const render = (content: React.ReactElement) => renderComponent(<NavigationProvider><NavigationMenuButton/>{content}</NavigationProvider>);

describe("PosBottomNavigation", () => {
  const onTabChange = jest.fn();

  beforeEach(() => jest.clearAllMocks());
  afterEach(async () => cleanup());

  it("omits a redundant Kitchen tab but restores the way back from Profile", async () => {
    const bar = (activeTab: string) => <WorkspaceBottomBar activeTab={activeTab}
      items={[{tab: "kitchen", label: "Kitchen", icon: "chef-hat"}]} onTabChange={onTabChange}/>;
    const screen = await renderComponent(bar("kitchen"));
    expect(screen.queryByRole("tablist")).toBeNull();
    await screen.rerender(bar("more"));
    await fireEvent.press(screen.getByRole("tab", {name: "Kitchen"}));
    expect(onTabChange).toHaveBeenCalledWith("kitchen");
  });

  it("keeps the selected tab when a phone layout changes to a tablet rail", async () => {
    const original = {window: Dimensions.get("window"), screen:Dimensions.get("screen")};
    const resize = async (width:number,height:number) => {
      const size = {...original.window,width,height};
      await act(async () => {Dimensions.set({window:size,screen:size});});
    };
    try {
      await resize(390,844);
      const view = await render(<PosBottomNavigation activeTab="Invoices" paymentsEnabled onTabChange={onTabChange}/>);
      for (const [width,height] of [[390,844],[768,1024],[1024,768]]) {
        await resize(width,height);
        expect(view.getByTestId("workspace-primary-navigation")).toHaveStyle({flexDirection:width < 768 ? "row" : "column"});
        expect(view.getByRole("tab",{name:"Sales",selected:true})).toBeTruthy();
      }
      expect(onTabChange).not.toHaveBeenCalled();
    } finally { await act(async()=>{Dimensions.set(original);}); }
  });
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

    expect(screen.getAllByLabelText(/^(Home|Sales|Payments|Stock|Shift)$/)
      .map(item => item.props.accessibilityLabel)).toEqual(["Home", "Sales", "Payments", "Shift"]);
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

    await fireEvent.press(screen.getByRole("tab", { name: "Shift" }));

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

    await fireEvent.press(screen.getByRole("button", { name: "Open navigation menu" }));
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

    await fireEvent.press(screen.getByRole("button", { name: "Open navigation menu" }));
    await fireEvent.press(screen.getByText("Customers"));

    expect(onTabChange).toHaveBeenCalledWith("Customers");
  });
});
