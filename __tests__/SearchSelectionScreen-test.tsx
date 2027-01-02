import { cleanup, fireEvent, render } from "@testing-library/react-native";
import { SearchSelectionRow, SearchSelectionScreen } from "@/features/pos/components/SearchSelectionScreen";
import { useAppearance } from "@/theme/AppearanceProvider";
import { darkPalette, lightPalette } from "@/theme/tokens";

jest.mock("react-native-paper", () => ({ Text: jest.requireActual("react-native").Text }));
jest.mock("@/theme/AppearanceProvider", () => ({ useAppearance: jest.fn() }));

const appearance = jest.mocked(useAppearance);
afterEach(async () => cleanup());

it.each([["light", lightPalette], ["dark", darkPalette]] as const)("uses shared %s tokens in a full-screen scrollable picker", async (_mode, palette) => {
  appearance.mockReturnValue({ palette } as ReturnType<typeof useAppearance>);
  const close = jest.fn(), select = jest.fn(), change = jest.fn();
  const screen = await render(<SearchSelectionScreen visible title="Choose record" closeLabel="Back to form" onClose={close}
    scrollTestID="selection-results" search={{ value: "query", onChange: change, label: "Search records" }}>
    <SearchSelectionRow label="A long customer or record name" description="Reference and secondary information" selected onPress={select} />
  </SearchSelectionScreen>);
  const modal = screen.getByTestId("search-selection-screen");
  expect(modal.props.presentationStyle).toBe("fullScreen");
  expect(modal.props.transparent).not.toBe(true);
  expect(screen.getByTestId("selection-results")).toHaveStyle({ flex: 1 });
  expect(screen.getByText("A long customer or record name")).toHaveStyle({ color: palette.onSurface });
  expect(screen.getByLabelText("Select A long customer or record name")).toHaveStyle({ backgroundColor: palette.navSelected });
  expect(screen.getByLabelText("Search records").props.autoCapitalize).toBe("none");
  await fireEvent.press(screen.getByLabelText("Clear search"));
  expect(change).toHaveBeenCalledWith("");
  expect(select).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Select A long customer or record name"));
  expect(select).toHaveBeenCalledTimes(1);
  await fireEvent(screen.getByTestId("search-selection-screen"), "requestClose");
  expect(close).toHaveBeenCalledTimes(1);
});
