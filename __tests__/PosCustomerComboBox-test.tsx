import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react-native";
import { createRef } from "react";
import { StyleSheet } from "react-native";

import { PosCustomerComboBox, type PosCustomerComboBoxHandle } from "@/features/pos/components/PosCustomerComboBox";
import { useCreatePosCustomer } from "@/features/pos/hooks/useCreatePosCustomer";
import { usePosCustomerSearch } from "@/features/pos/hooks/usePosCustomerSearch";
import { lightPalette } from "@/theme/tokens";

jest.mock("react-native-paper", () => ({ Text: jest.requireActual("react-native").Text }));
jest.mock("@/features/pos/hooks/usePosCustomerSearch", () => ({ usePosCustomerSearch: jest.fn() }));
jest.mock("@/features/pos/hooks/useCreatePosCustomer", () => ({ useCreatePosCustomer: jest.fn() }));

const mockCreation = jest.mocked(useCreatePosCustomer);
const mockSearch = jest.mocked(usePosCustomerSearch);
const create = jest.fn();
const onSelect = jest.fn();
const searchLabel = "Search customer names, phone or email";
const acme = { customer: "CUST-001", customerName: "Acme Stores", defaultPriceList: null, email: null, mobile: "0700000001" };
const brian = { customer: "CUST-002", customerName: "Brian Kamau", defaultPriceList: null, email: null, mobile: "0700000002" };

describe("full-screen customer selection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    create.mockReset();
    mockSearch.mockReturnValue({ error: null, isLoading: false, isRefreshing: false, isStale: false,
      lastUpdated: null, reload: jest.fn(), rows: [acme, brian] });
    mockCreation.mockReturnValue({ create, error: null, isCreating: false });
  });
  afterEach(async () => cleanup());

  it("opens a full-screen search and changes the sale only when a result is chosen", async () => {
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose cart customer"
      allowCustomerCreation={false} onSelect={onSelect} posProfile="POS-001"
      selectedCustomer={acme} />);
    expect(screen.getByLabelText("Choose cart customer").props.accessibilityValue.text).toBe(acme.customerName);
    await fireEvent.press(screen.getByLabelText("Choose cart customer"));
    expect(screen.getByTestId("search-selection-screen").props.presentationStyle).toBe("fullScreen");
    await fireEvent.changeText(screen.getByLabelText(searchLabel), "brian");
    expect(onSelect).not.toHaveBeenCalled();
    expect(mockSearch).toHaveBeenCalledWith("brian", true, "POS-001");
    expect(screen.getByLabelText("Select customer Acme Stores").props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByLabelText("Select customer Brian Kamau"));
    expect(onSelect).toHaveBeenCalledWith(brian);
    expect(screen.queryByLabelText(searchLabel)).toBeNull();
  });

  it("keeps server-normalized phone matches instead of filtering them again", async () => {
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation={false} onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await fireEvent.changeText(screen.getByLabelText(searchLabel), "+254 700 000 001");
    expect(screen.getByLabelText("Select customer Acme Stores")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("preserves selection when backing out, and starts a fresh search on reopening", async () => {
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation={false} onSelect={onSelect} selectedCustomer={acme} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await fireEvent.changeText(screen.getByLabelText(searchLabel), "different");
    await fireEvent.press(screen.getByLabelText("Close customer options"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Choose customer").props.accessibilityValue.text).toBe(acme.customerName);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    expect(screen.getByLabelText(searchLabel).props.value).toBe("");
  });

  it("handles native Back without changing the customer", async () => {
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation={false} onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await fireEvent(screen.getByTestId("search-selection-screen"), "requestClose");
    expect(screen.queryByLabelText(searchLabel)).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("uses the available scroll area and does not select or close while dragging", async () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({ ...acme, customer: `C-${index}`, customerName: `Customer ${index}` }));
    mockSearch.mockReturnValue({ ...mockSearch("", true), rows });
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation={false} floatingOptions onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    const list = screen.getByTestId("customer-combobox-results-scroll");
    expect(StyleSheet.flatten(list.props.style)).toMatchObject({ flex: 1 });
    expect(StyleSheet.flatten(list.props.style).maxHeight).toBeUndefined();
    expect(list.props.keyboardShouldPersistTaps).toBe("handled");
    const stopPropagation = jest.fn();
    await fireEvent(list, "touchStart", { stopPropagation });
    expect(stopPropagation).toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Select customer Customer 29"));
    expect(onSelect).toHaveBeenCalledWith(rows[29]);
  });

  it("supports the existing imperative dismissal without selecting", async () => {
    const ref = createRef<PosCustomerComboBoxHandle>();
    const screen = await render(<PosCustomerComboBox ref={ref} accessibilityLabel="Choose customer" allowCustomerCreation={false} onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await act(() => ref.current?.dismiss());
    expect(screen.queryByLabelText(searchLabel)).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("clears the search text without clearing the selected customer", async () => {
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation={false} selectedCustomer={acme} onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await fireEvent.changeText(screen.getByLabelText(searchLabel), "query");
    await fireEvent.press(screen.getByLabelText("Clear search"));
    expect(screen.getByLabelText(searchLabel).props.value).toBe("");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does not reselect the current customer", async () => {
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation={false} selectedCustomer={acme} onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await fireEvent.press(screen.getByLabelText("Select customer Acme Stores"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(searchLabel)).toBeNull();
  });

  it("preserves permission-controlled customer creation", async () => {
    const props = { accessibilityLabel: "Choose customer", onSelect, posProfile: "POS-001" };
    const screen = await render(<PosCustomerComboBox {...props} allowCustomerCreation={false} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    expect(screen.queryByLabelText("Create customer")).toBeNull();
    await screen.rerender(<PosCustomerComboBox {...props} allowCustomerCreation />);
    create.mockResolvedValue({ customer: "CUST-003", customerName: "New Stores" });
    await fireEvent.press(screen.getByLabelText("Create customer"));
    await fireEvent.changeText(screen.getByLabelText("New customer name"), "New Stores");
    await fireEvent.press(screen.getByLabelText("Save customer"));
    await waitFor(() => expect(create).toHaveBeenCalledWith("New Stores", "POS-001"));
    expect(onSelect).toHaveBeenCalledWith({ customer: "CUST-003", customerName: "New Stores" });
  });

  it("hides creation when the permission is removed while the screen is open", async () => {
    const props = { accessibilityLabel: "Choose customer", onSelect };
    const screen = await render(<PosCustomerComboBox {...props} allowCustomerCreation />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await fireEvent.press(screen.getByLabelText("Create customer"));
    expect(screen.getByLabelText("New customer name")).toBeTruthy();
    await screen.rerender(<PosCustomerComboBox {...props} allowCustomerCreation={false} />);
    expect(screen.queryByLabelText("New customer name")).toBeNull();
    expect(screen.queryByLabelText("Create customer")).toBeNull();
    expect(screen.getByLabelText(searchLabel)).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does not change a sale if customer creation finishes after cancellation", async () => {
    let finish!: (customer: typeof acme) => void;
    create.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    await fireEvent.press(screen.getByLabelText("Create customer"));
    await fireEvent.changeText(screen.getByLabelText("New customer name"), "New Stores");
    await fireEvent.press(screen.getByLabelText("Save customer"));
    await fireEvent.press(screen.getByLabelText("Back to customer search"));
    await fireEvent.press(screen.getByLabelText("Close customer options"));
    await act(() => finish(acme));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("keeps loading, empty and retry states accessible", async () => {
    const props = { accessibilityLabel: "Choose customer", allowCustomerCreation: false, onSelect };
    const screen = await render(<PosCustomerComboBox {...props} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    const current = mockSearch("", true);
    mockSearch.mockReturnValue({ ...current, rows: [], isLoading: true });
    await screen.rerender(<PosCustomerComboBox {...props} />);
    expect(screen.getByText("Loading customers…")).toBeTruthy();
    mockSearch.mockReturnValue({ ...current, rows: [] });
    await screen.rerender(<PosCustomerComboBox {...props} />);
    expect(screen.getByText("No customers found.")).toBeTruthy();
    mockSearch.mockReturnValue({ ...current, rows: [], error: "Reconnect to search." });
    await screen.rerender(<PosCustomerComboBox {...props} />);
    await fireEvent.press(screen.getByText("Retry"));
    expect(current.reload).toHaveBeenCalled();
  });

  it("does not open when disabled and preserves the invalid border", async () => {
    const screen = await render(<PosCustomerComboBox accessibilityLabel="Choose customer" allowCustomerCreation={false} disabled invalid onSelect={onSelect} />);
    await fireEvent.press(screen.getByLabelText("Choose customer"));
    expect(screen.queryByLabelText(searchLabel)).toBeNull();
    expect(screen.getByTestId("customer-combobox-input-row")).toHaveStyle({ borderColor: lightPalette.error });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
