import { act, cleanup, fireEvent, render } from "@testing-library/react-native";
import { Dimensions, StyleSheet, Text } from "react-native";
import { PosCartBody } from "@/features/pos/components/PosCartLayout";
import { PosUomPickerSheet } from "@/features/pos/components/PosUomPickerSheet";

jest.mock("react-native-safe-area-context", () => jest.requireActual("react-native-safe-area-context/jest/mock").default);
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), isLoaded: () => true }));
const initial = Dimensions.get("window");
afterEach(async () => { await cleanup(); await act(() => Dimensions.set({ window: initial, screen: initial })); });

it.each([799, 800, 1180])("only pins an explicitly supplied selling header at height %s", async height => {
  await act(() => Dimensions.set({ window: { ...initial, height }, screen: { ...initial, height } }));
  const screen = await render(<PosCartBody><Text>Expanded stock item</Text><Text>Next item</Text></PosCartBody>);
  expect(screen.getByTestId("cart-body-scroll").props.stickyHeaderIndices).toBeUndefined();
  await screen.rerender(<PosCartBody stickyHeader><Text>Customer</Text><Text>Item</Text></PosCartBody>);
  expect(screen.getByTestId("cart-body-scroll").props.stickyHeaderIndices).toEqual(height >= 800 ? [0] : undefined);
});

it("bounds long unit choices and preserves selection and dismissal", async () => {
  const select = jest.fn(), dismiss = jest.fn();
  const screen = await render(<PosUomPickerSheet visible itemName="Milk" selectedUom="Unit 0" options={Array.from({ length: 30 }, (_, i) => ({ uom: `Unit ${i}`, conversion_factor: i + 1 }))} onSelect={select} onDismiss={dismiss} />);
  const scroll = screen.getByTestId("uom-options-scroll");
  expect(StyleSheet.flatten(screen.getByTestId("uom-picker-panel").props.style).maxHeight).toBeLessThan(Dimensions.get("window").height);
  expect(StyleSheet.flatten(scroll.props.style).flexShrink).toBe(1);
  expect(scroll.props.keyboardShouldPersistTaps).toBe("handled");
  await fireEvent.press(screen.getByLabelText("Use unit Unit 29"));
  expect(select).toHaveBeenCalledWith("Unit 29");
  await fireEvent.press(screen.getByLabelText("Close unit picker"));
  expect(dismiss).toHaveBeenCalledTimes(1);
});
