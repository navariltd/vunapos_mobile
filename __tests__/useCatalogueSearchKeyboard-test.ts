import { renderHook } from "@testing-library/react-native";
import { Keyboard, TextInput } from "react-native";
import { useCatalogueSearchKeyboard } from "@/features/pos/hooks/useCatalogueSearchKeyboard";

afterEach(() => jest.restoreAllMocks());
it("dismisses the search keyboard on acceptance, including repeated additions", async () => {
  jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
  const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
  const { result } = await renderHook(useCatalogueSearchKeyboard);
  result.current.searchInputRef.current = { isFocused: () => true } as TextInput;
  const accepted = result.current.dismissAfterAdd();
  expect(dismiss).not.toHaveBeenCalled(); // Starting selection is not acceptance.
  accepted();
  result.current.dismissAfterAdd()();
  expect(dismiss).toHaveBeenCalledTimes(2);
});
it.each(["unfocused", "replaced", "hidden"] as const)("does not steal focus when search is %s", async (state) => {
  jest.spyOn(Keyboard, "isVisible").mockReturnValue(state !== "hidden");
  const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
  const { result } = await renderHook(useCatalogueSearchKeyboard);
  const focused = jest.fn(() => true);
  result.current.searchInputRef.current = { isFocused: focused } as unknown as TextInput;
  const accepted = result.current.dismissAfterAdd();
  if (state === "unfocused") focused.mockReturnValue(false);
  if (state === "replaced") result.current.searchInputRef.current = null;
  accepted();
  expect(dismiss).not.toHaveBeenCalled();
});
