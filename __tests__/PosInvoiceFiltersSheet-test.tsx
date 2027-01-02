import { fireEvent, render } from "@testing-library/react-native";

jest.mock("react-native-paper", () => ({
  Text: require("react-native").Text,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("@/theme/AppearanceProvider", () => ({
  useAppearance: () => ({ palette: require("@/theme/tokens").lightPalette }),
}));

import { PosInvoiceFiltersSheet } from "@/features/pos/components/PosInvoiceFiltersSheet";
import type { PosInvoiceHistoryFilters } from "@/features/pos/types";

const filters: PosInvoiceHistoryFilters = {
  currentShift: true,
  customer: "",
  documentType: "Invoice",
  fromDate: "",
  invoice: "",
  paymentMode: "",
  saleType: "",
  status: "",
  toDate: "",
};

describe("PosInvoiceFiltersSheet", () => {
  it("uses a compact shift switch and preserves exact-match filters under More filters", async () => {
    const onChange = jest.fn();
    const props = {
      filters,
      onApply: jest.fn(),
      onChange,
      onClear: jest.fn(),
      onDismiss: jest.fn(),
      paymentModes: ["Cash"],
      visible: true,
    };
    const screen = await render(<PosInvoiceFiltersSheet {...props} />);

    expect(screen.getByLabelText("Current shift only").props.value).toBe(true);
    expect(screen.queryByLabelText("Filter by invoice number")).toBeNull();
    await fireEvent.press(screen.getByText("More filters"));
    expect(screen.getByLabelText("Filter by invoice number")).toBeTruthy();
    expect(screen.getByLabelText("Filter by customer ID")).toBeTruthy();
    await fireEvent.press(screen.getByText("Apply"));
    expect(props.onApply).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByText("Clear"));
    expect(onChange).toHaveBeenCalledWith("status", "");
    expect(onChange).toHaveBeenCalledWith("currentShift", false);
    expect(props.onDismiss).not.toHaveBeenCalled();
    await fireEvent(
      screen.getByLabelText("Current shift only"),
      "valueChange",
      false,
    );
    expect(onChange).toHaveBeenCalledWith("currentShift", false);

    await screen.rerender(
      <PosInvoiceFiltersSheet
        {...props}
        filters={{ ...filters, currentShift: false }}
      />,
    );
    expect(screen.getByLabelText("Current shift only").props.value).toBe(false);
    expect(screen.queryByText("On")).toBeNull();
    expect(screen.queryByText("Off")).toBeNull();
  });

  it("uses ERPNext Sales Order statuses when filtering orders", async () => {
    const screen = await render(
      <PosInvoiceFiltersSheet
        documentType="Order"
        filters={{ ...filters, documentType: "Order" }}
        onApply={jest.fn()}
        onChange={jest.fn()}
        onClear={jest.fn()}
        onDismiss={jest.fn()}
        paymentModes={["Cash"]}
        visible
      />,
    );

    await fireEvent.press(screen.getByLabelText("Select invoice status"));

    expect(screen.getByText("To deliver and bill")).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByText("Submitted")).toBeTruthy();
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.getByText("On hold")).toBeTruthy();
    expect(screen.queryByText("Credit note")).toBeNull();
  });
});
