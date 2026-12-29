import { fireEvent, render } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import { StockActions, StockItems } from "@/features/stock/StockDocumentUi";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 24, left: 0, right: 0 }),
}));
jest.mock("@/theme/useSellingPalette", () => ({
  useSellingPalette: () => ({
    primary: "orange", onPrimary: "white", onSurface: "black",
    surface: "white", surfaceContainer: "gray", surfaceContainerHigh: "silver",
    border: "gray", scrim: "rgba(0,0,0,0.4)",
  }),
}));

it("shows two-column return summaries without a redundant mobile quantity label", async () => {
  const screen=await render(<StockItems mobileLayout="summary" columns={["Item","Quantity"]}
    rows={[[<Text key="item">Milk · F60</Text>,<Text key="qty">1 Pcs</Text>]]}/>);
  expect(screen.getByText("Milk · F60")).toBeTruthy();
  expect(screen.getByText("1 Pcs")).toBeTruthy();
  expect(screen.queryByText("Quantity")).toBeNull();
});

it("keeps labelled mobile metadata in the default stock item layout", async () => {
  const screen=await render(<StockItems columns={["Item","Quantity"]}
    rows={[[<Text key="item">Milk</Text>,<Text key="qty">1 Pcs</Text>]]}/>);
  expect(screen.getByText("Quantity")).toBeTruthy();
});

it("separates the workflow menu from the page and dismisses without executing", async () => {
  const choose = jest.fn();
  const action = { action: "Send for approval", next_state: "Pending" };
  const screen = await render(<StockActions actions={[action]} onChoose={choose} />);
  await fireEvent.press(screen.getByText("Actions"));
  const backdrop = screen.getByLabelText("Close actions menu");
  expect(StyleSheet.flatten(backdrop.props.style).backgroundColor).toBe("rgba(0,0,0,0.4)");
  const panel = StyleSheet.flatten(screen.getByTestId("stock-actions-panel").props.style);
  expect(panel.backgroundColor).toBe("silver");
  expect(panel.elevation).toBeGreaterThan(0);
  expect(panel.bottom).toBeGreaterThan(24);
  await fireEvent.press(backdrop);
  expect(choose).not.toHaveBeenCalled();
  expect(screen.queryByTestId("stock-actions-panel")).toBeNull();
  await fireEvent.press(screen.getByText("Actions"));
  await fireEvent.press(screen.getByText("Send for approval"));
  expect(choose).toHaveBeenCalledTimes(1);
  expect(choose).toHaveBeenCalledWith(action);
});
