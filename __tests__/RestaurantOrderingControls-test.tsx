import { fireEvent, render, renderHook, act } from "@testing-library/react-native";
import { useState } from "react";
import { PaperProvider } from "react-native-paper";
import { ItemGroupSelector } from "@/features/pos/components/ItemGroupSelector";
import { HeaderModeSelector, type HeaderMode } from "@/features/shell/components/HeaderModeSelector";
import { RestaurantHeaderModeContext, useRestaurantHeaderMode } from "@/features/restaurant/components/RestaurantHeaderMode";

jest.mock("expo-router", () => ({ useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]) }));
jest.mock("@/theme/AppearanceProvider", () => ({ useAppearance: () => ({ palette: require("@/theme/tokens").lightPalette }) }));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 }) }));

it("keeps the latest committed handler without re-registering unchanged mode controls", async () => {
  const setMode = jest.fn();
  const first = jest.fn();
  const latest = jest.fn();
  const initial: HeaderMode = { label: "Service mode", value: "Dine In", options: [{ value: "Dine In", label: "Dine In" }], onChange: first };
  const hook = await renderHook(({ mode }: { mode: HeaderMode | null }) => useRestaurantHeaderMode(mode), {
    initialProps: { mode: initial as HeaderMode | null },
    wrapper: ({ children }) => <RestaurantHeaderModeContext.Provider value={setMode}>{children}</RestaurantHeaderModeContext.Provider>,
  });
  const registered = setMode.mock.calls[0][0] as HeaderMode;
  await hook.rerender({ mode: { ...initial, onChange: latest } });
  expect(setMode).toHaveBeenCalledTimes(1);
  await act(() => registered.onChange("Takeaway"));
  expect(latest).toHaveBeenCalledWith("Takeaway");
  expect(first).not.toHaveBeenCalled();
  await hook.rerender({ mode: { ...initial, value: "Takeaway", disabled: true } });
  expect(setMode.mock.lastCall?.[0]).toMatchObject({ value: "Takeaway", disabled: true });
  await hook.rerender({ mode: null });
  expect(setMode.mock.lastCall?.[0]).toBeNull();
  await hook.unmount();
});

it("searches groups, selects and clears the active filter", async () => {
  function Control() {
    const [value, onChange] = useState("");
    return <ItemGroupSelector value={value} onChange={onChange} options={[{ value: "Food", label: "Food" }, { value: "Drinks", label: "Drinks" }]} />;
  }
  const screen = await render(<PaperProvider><Control /></PaperProvider>);
  await fireEvent.press(screen.getByLabelText("Item groups: All Groups"));
  await fireEvent.changeText(screen.getByLabelText("Search item groups"), "Drink");
  expect(screen.queryByText("Food")).toBeNull();
  await fireEvent.press(screen.getByText("Drinks"));
  expect(screen.getByLabelText("Item groups: Drinks")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Clear item group: Drinks"));
  expect(screen.getByLabelText("Item groups: All Groups")).toBeTruthy();
});

it("registers the service selector in chrome and removes it when the screen unmounts", async () => {
  const change = jest.fn();
  function Ordering() {
    useRestaurantHeaderMode({ label: "Service mode", value: "Dine In", options: [{ value: "Dine In", label: "Dine In" }, { value: "Takeaway", label: "Takeaway" }], disabled: true, onChange: change });
    return null;
  }
  function Chrome({ show }: { show: boolean }) {
    const [mode, setMode] = useState<HeaderMode | null>(null);
    return <RestaurantHeaderModeContext.Provider value={setMode}>{mode && <HeaderModeSelector {...mode} />}{show && <Ordering />}</RestaurantHeaderModeContext.Provider>;
  }
  const screen = await render(<PaperProvider><Chrome show /></PaperProvider>);
  expect(screen.getByLabelText("Service mode: Dine In")).toBeDisabled();
  expect(change).not.toHaveBeenCalled();
  await act(async () => screen.rerender(<PaperProvider><Chrome show={false} /></PaperProvider>));
  expect(screen.queryByLabelText("Service mode: Dine In")).toBeNull();
});
