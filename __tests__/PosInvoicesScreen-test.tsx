import {
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react-native";
import { StyleSheet, useWindowDimensions } from "react-native";

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 1024, height: 768, scale: 1, fontScale: 1 })),
}));

jest.mock("react-native/Libraries/Lists/FlatList", () => {
  const React = require("react");
  const View = require("react-native/Libraries/Components/View/View").default;

  return {
    __esModule: true,
    default: ({
      data = [],
      ListEmptyComponent,
      ListFooterComponent,
      ListHeaderComponent,
      renderItem,
      ...rest
    }: {
      data?: unknown[];
      ListEmptyComponent?: unknown;
      ListFooterComponent?: unknown;
      ListHeaderComponent?: unknown;
      renderItem: ({ item, index }: { item: unknown; index: number }) => unknown;
      testID?: string;
      onEndReached?: () => void;
      onScroll?: unknown;
    }) =>
      React.createElement(
        View,
        { testID: rest.testID, onEndReached: rest.onEndReached, onScroll: rest.onScroll },
        ListHeaderComponent,
        data.length
          ? data.map((item, index) =>
              React.createElement(
                React.Fragment,
                { key: index },
                renderItem({ item, index }),
              ),
            )
          : ListEmptyComponent,
        ListFooterComponent,
      ),
  };
});

jest.mock("react-native-paper", () => ({
  Text: require("react-native").Text,
}));

jest.mock("@/features/pos/hooks/usePosBootstrap", () => ({
  usePosBootstrap: jest.fn(),
}));

jest.mock("@/features/pos/hooks/usePosInvoiceHistory", () => ({
  usePosInvoiceHistory: jest.fn(),
}));

jest.mock("@/features/pos/hooks/usePosHeldInvoices", () => ({
  usePosHeldInvoices: jest.fn(),
}));

jest.mock("@/features/pos/components/PosInvoiceListItem", () => ({
  PosInvoiceListItem: ({
    compactSalesOrder,
    invoice,
    onPress,
    actions,
  }: {
    compactSalesOrder?: boolean;
    invoice: { invoiceNumber: string; postedAt: string };
    onPress: () => void;
    actions?: import("react").ReactNode;
  }) => {
    const { Pressable, Text, View } = require("react-native");
    return (
      <View>
      <Pressable
        accessibilityLabel={`Open ${invoice.invoiceNumber}`}
        onPress={onPress}
      >
        <Text testID={`invoice-card-${invoice.invoiceNumber}`}>
          {compactSalesOrder ? "compact" : "standard"}
        </Text>
        <Text testID={`invoice-date-${invoice.invoiceNumber}`}>
          {invoice.postedAt}
        </Text>
      </Pressable>
      {actions}
      </View>
    );
  },
}));

jest.mock("@/features/pos/components/PosInvoiceFiltersSheet", () => ({
  PosInvoiceFiltersSheet: ({
    filters,
    onApply,
    onChange,
    onClear,
    visible,
  }: {
    filters: { currentShift: boolean; invoice: string; status: string };
    onApply: () => void;
    onChange: (
      field: "invoice" | "currentShift" | "status",
      value: string | boolean,
    ) => void;
    onClear: () => void;
    visible: boolean;
  }) => {
    const { Pressable, Text, View } = require("react-native");
    return visible ? (
      <View>
        <Text>Draft invoice: {filters.invoice || "none"}</Text>
        {["Draft", "Submitted", "Cancelled"].map(status => <Pressable key={status}
          accessibilityLabel={`Filter orders: ${status}`} onPress={() => onChange("status", status)}>
          <Text>{status}</Text>
        </Pressable>)}
        <Pressable
          accessibilityLabel="Set draft invoice"
          onPress={() => onChange("invoice", "SINV-0002")}
        >
          <Text>Set draft invoice</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Disable current shift"
          onPress={() => onChange("currentShift", false)}
        >
          <Text>Disable current shift</Text>
        </Pressable>
        <Pressable accessibilityLabel="Apply draft filters" onPress={onApply}>
          <Text>Apply draft filters</Text>
        </Pressable>
        <Pressable accessibilityLabel="Clear draft filters" onPress={onClear}>
          <Text>Clear draft filters</Text>
        </Pressable>
      </View>
    ) : null;
  },
}));

import { usePosBootstrap } from "@/features/pos/hooks/usePosBootstrap";
import { usePosHeldInvoices } from "@/features/pos/hooks/usePosHeldInvoices";
import { usePosInvoiceHistory } from "@/features/pos/hooks/usePosInvoiceHistory";
import { PosInvoicesScreen } from "@/features/pos/screens/PosInvoicesScreen";

const mockUsePosBootstrap = jest.mocked(usePosBootstrap);
const mockUsePosHeldInvoices = jest.mocked(usePosHeldInvoices);
const mockUsePosInvoiceHistory = jest.mocked(usePosInvoiceHistory);
const onBackToPos = jest.fn();
const onOpenInvoice = jest.fn();
const onRestoreHeld = jest.fn();

const historyResult = {
  data: {
    has_more: true,
    invoices: [
      {
        currency: "KES",
        customer: "CUST-001",
        customer_name: "Example customer",
        doctype: "POS Invoice",
        grand_total: 100,
        is_return: false,
        name: "POS-INV-0001",
        outstanding_amount: 0,
        payments: [],
        posting_date: "2026-09-12",
        posting_time: "09:30:00",
        rounded_total: 100,
        status: "Paid",
        total_qty: 1,
        vunapos_credit_sale: 0,
      },
    ],
    summary: {
      credit_outstanding: 0,
      credit_sales: 0,
      gross_sales: 100,
      invoice_count: 1,
      outstanding: 0,
      returns: 0,
    },
  },
  error: null,
  isLoading: false,
};

describe("PosInvoicesScreen", () => {
  it("restores Sales Orders and the chosen Draft filter after returning to Sales", async () => {
    const remember = jest.fn();
    const screen = await render(<PosInvoicesScreen onOpenInvoice={onOpenInvoice} onRestoreHeld={onRestoreHeld} onViewStateChange={remember} />);
    await fireEvent.press(screen.getByRole("tab", { name: "Sales Orders" }));
    await fireEvent.press(screen.getByLabelText("Open invoice filters"));
    await fireEvent.press(screen.getByLabelText("Filter orders: Draft"));
    await fireEvent.press(screen.getByLabelText("Apply draft filters"));
    const saved = remember.mock.calls.at(-1)?.[0];
    expect(saved.filters).toMatchObject({ documentType: "Order", status: "Draft" });
    await screen.unmount();
    const restored = await render(<PosInvoicesScreen onOpenInvoice={onOpenInvoice} onRestoreHeld={onRestoreHeld} initialViewState={saved} />);
    expect(restored.getByRole("tab", { name: "Sales Orders" }).props.accessibilityState.selected).toBe(true);
    expect(restored.queryByRole("tab", { name: "Draft Orders" })).toBeNull();
    expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ documentType: "Order", status: "Draft" }), start: 0,
    }));
    await fireEvent.press(restored.getByRole("tab", { name: "Sales Orders" }));
    expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ documentType: "Order", status: "Draft" }),
    }));
  });
  it("migrates legacy Draft Orders navigation into the Draft filter", async () => {
    const remember = jest.fn();
    const screen = await render(<PosInvoicesScreen onOpenInvoice={onOpenInvoice} onRestoreHeld={onRestoreHeld} onViewStateChange={remember} />);
    const saved = remember.mock.calls.at(-1)?.[0];
    await screen.unmount();
    const restored = await render(<PosInvoicesScreen onOpenInvoice={onOpenInvoice} initialViewState={{
      ...saved, search: "Example", filters: { ...saved.filters, documentType: "Draft Order", status: "" },
    }} />);
    expect(restored.getByRole("tab", { name: "Sales Orders" }).props.accessibilityState.selected).toBe(true);
    expect(restored.getByLabelText("Search transactions").props.value).toBe("Example");
    expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ documentType: "Order", status: "Draft" }),
    }));
  });

  it("omits the heading on phones while retaining document tabs and draft actions", async () => {
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 360, height: 720, scale: 1, fontScale: 1 });
    const screen = await renderScreen();
    expect(screen.queryByText("Sales history")).toBeNull();
    expect(screen.getByRole("tab", { name: "Sales Invoices" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("tab", { name: "Draft Invoices" }));
    expect(screen.queryByText("Sales history")).toBeNull();
    expect(screen.getByRole("tab", { name: "Draft Invoices" }).props.accessibilityState.selected).toBe(true);
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 1024, height: 768, scale: 1, fontScale: 1 });
  });
  it("uses matching tab labels and shows directional scroll availability without changing the selected tab", async () => {
    const screen = await renderScreen();
    for (const name of ["Sales Invoices", "Draft Invoices", "Sales Orders", "Checkout Queue"]) {
      expect(screen.getByRole("tab", { name })).toBeTruthy();
    }
    const tabs = screen.getByTestId("sales-document-tabs");
    await fireEvent(tabs, "layout", { nativeEvent: { layout: { width: 260 } } });
    await fireEvent(tabs, "contentSizeChange", 800, 44);
    expect(screen.getByLabelText("Scroll tabs left").props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText("Scroll tabs right").props.accessibilityState.disabled).toBe(false);
    await fireEvent.scroll(tabs, { nativeEvent: { contentOffset: { x: 540, y: 0 } } });
    expect(screen.getByLabelText("Scroll tabs right").props.accessibilityState.disabled).toBe(true);
    expect(screen.getByRole("tab", { name: "Sales Invoices" }).props.accessibilityState.selected).toBe(true);
  });
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 1024, height: 768, scale: 1, fontScale: 1 });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ mode_of_payment: "Cash" }],
        pos_profile: {
          currency: "KES",
          currency_precision: 2,
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    } as unknown as ReturnType<typeof usePosBootstrap>);
    mockUsePosInvoiceHistory.mockReturnValue(
      historyResult as unknown as ReturnType<typeof usePosInvoiceHistory>,
    );
    mockUsePosHeldInvoices.mockReturnValue({
      data: [],
      error: null,
      isLoading: false,
      reload: jest.fn(),
    } as unknown as ReturnType<typeof usePosHeldInvoices>);
  });

  afterEach(async () => {
    await cleanup();
  });

  async function renderScreen() {
    return render(
      <PosInvoicesScreen
        onBackToPos={onBackToPos}
        onOpenInvoice={onOpenInvoice}
        onRestoreHeld={onRestoreHeld}
      />,
    );
  }

  it("keeps tabs available and reveals search when phone scrolling reverses", async () => {
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 360, height: 720, scale: 1, fontScale: 1 });
    const screen = await renderScreen();
    const list = screen.getByTestId("sales-history-list");
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 160 } } });
    expect(screen.getByTestId("sales-search-controls", { includeHiddenElements: true })).toHaveStyle({ display: "none" });
    expect(screen.getByTestId("sales-document-tabs")).toBeTruthy();
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 130 } } });
    expect(screen.getByTestId("sales-search-controls")).toHaveStyle({ display: "flex" });
  });

  it("starts with the current-shift invoice history and opens a selected invoice", async () => {
    const screen = await renderScreen();

    expect(screen.getByTestId("sales-document-tabs").props.horizontal).toBe(true);
    expect(screen.getByText("Sales history")).toHaveStyle({
      fontSize: 16,
      lineHeight: 21,
    });
    expect(
      screen.queryByText("Review completed sales from this POS workspace."),
    ).toBeNull();
    const renderedTabs = JSON.stringify(screen.toJSON());
    expect(renderedTabs.indexOf("Sales Invoices")).toBeLessThan(
      renderedTabs.indexOf("Draft Invoices"),
    );
    expect(renderedTabs.indexOf("Draft Invoices")).toBeLessThan(
      renderedTabs.indexOf("Sales Orders"),
    );
    expect(renderedTabs.indexOf("Sales Orders")).toBeLessThan(
      renderedTabs.indexOf("Checkout Queue"),
    );
    expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: expect.objectContaining({
          currentShift: true,
          documentType: "Invoice",
        }),
        posProfile: "POS-001",
        start: 0,
      }),
    );
    expect(screen.queryByText("Previous")).toBeNull();
    expect(screen.queryByText("Next")).toBeNull();
    expect(screen.getByTestId("invoice-date-POS-INV-0001")).toHaveTextContent(
      "12/09/2026 · 09:30",
    );
    expect(screen.getByText("12/09/2026")).toBeTruthy();
    expect(screen.queryByText(/September/)).toBeNull();

    fireEvent.press(screen.getByLabelText("Open POS-INV-0001"));

    expect(onOpenInvoice).toHaveBeenCalledWith({
      doctype: "POS Invoice",
      name: "POS-INV-0001",
    });
  });

  it("formats non-padded backend times without a trailing colon", async () => {
    mockUsePosInvoiceHistory.mockReturnValue({
      ...historyResult,
      data: {
        ...historyResult.data,
        invoices: [
          {
            ...historyResult.data.invoices[0],
            posting_time: "3:55:00",
          },
        ],
      },
    } as unknown as ReturnType<typeof usePosInvoiceHistory>);

    const screen = await renderScreen();

    expect(screen.getByTestId("invoice-date-POS-INV-0001")).toHaveTextContent(
      "12/09/2026 · 3:55",
    );
  });

  it("changes the history query when switching to orders history", async () => {
    const screen = await renderScreen();

    expect(
      screen.getByRole("tab", { name: "Sales Invoices" }).props
        .accessibilityState,
    ).toEqual({
      selected: true,
    });
    expect(
      screen.getByRole("tab", { name: "Sales Orders" }).props
        .accessibilityState,
    ).toEqual({
      selected: false,
    });

    fireEvent.press(screen.getByRole("tab", { name: "Sales Orders" }));

    await waitFor(() =>
      expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filters: expect.objectContaining({ documentType: "Order" }),
          start: 0,
        }),
      ),
    );
    expect(
      screen.getByRole("tab", { name: "Sales Orders" }).props
        .accessibilityState,
    ).toEqual({
      selected: true,
    });
    expect(screen.getByTestId("invoice-card-POS-INV-0001")).toHaveTextContent(
      "compact",
    );
    expect(screen.getByLabelText("View sales summary")).toBeTruthy();
  });

  it("shows only order tabs and queries orders for an order-locked POS Profile", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ mode_of_payment: "Cash" }],
        pos_profile: {
          allow_order_type_change: false,
          currency: "KES",
          currency_precision: 2,
          default_order_type: "Sales Order",
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    } as unknown as ReturnType<typeof usePosBootstrap>);

    const screen = await renderScreen();

    await waitFor(() =>
      expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filters: expect.objectContaining({ documentType: "Order" }),
        }),
      ),
    );
    expect(screen.getByRole("tab", { name: "Sales Orders" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Draft Orders" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Sales Invoices" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Draft Invoices" })).toBeNull();

    await fireEvent.press(screen.getByLabelText("Open invoice filters"));
    await fireEvent.press(screen.getByLabelText("Filter orders: Draft"));
    await fireEvent.press(screen.getByLabelText("Apply draft filters"));
    expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ documentType: "Order", status: "Draft" }),
    }));
  });

  it("shows only invoice tabs for an invoice-locked POS Profile", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ mode_of_payment: "Cash" }],
        pos_profile: {
          allow_order_type_change: false,
          currency: "KES",
          currency_precision: 2,
          default_order_type: "Sales Invoice",
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    } as unknown as ReturnType<typeof usePosBootstrap>);

    const screen = await renderScreen();

    expect(screen.getByRole("tab", { name: "Sales Invoices" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Draft Invoices" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Sales Orders" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Draft Orders" })).toBeNull();
  });

  it("shows each posted-history summary in a dismissible modal", async () => {
    const screen = await renderScreen();

    fireEvent.press(screen.getByLabelText("View sales summary"));

    expect(await screen.findByText("Invoices summary")).toBeTruthy();
    expect(screen.getByText("Gross sales")).toBeTruthy();
    expect(screen.getByText("Credit outstanding")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Close sales summary"));

    await waitFor(() =>
      expect(screen.queryByText("Invoices summary")).toBeNull(),
    );
  });

  it("updates and dismisses the summary modal from Sales Orders", async () => {
    const screen = await renderScreen();

    fireEvent.press(screen.getByRole("tab", { name: "Sales Orders" }));
    await screen.findByLabelText("View sales summary");
    fireEvent.press(screen.getByLabelText("View sales summary"));

    expect(await screen.findByText("Orders summary")).toBeTruthy();
    expect(screen.queryByText("Outstanding")).toBeNull();
    expect(screen.queryByText("Credit outstanding")).toBeNull();

    fireEvent.press(screen.getByLabelText("Dismiss sales summary"));

    await waitFor(() =>
      expect(screen.queryByText("Orders summary")).toBeNull(),
    );
  });

  it.each(["Draft", "Submitted", "Cancelled"] as const)("filters unified Sales Orders by %s", async status => {
    const screen = await renderScreen();
    await fireEvent.press(screen.getByRole("tab", { name: "Sales Orders" }));
    await fireEvent.press(screen.getByLabelText("Open invoice filters"));
    await fireEvent.press(screen.getByLabelText(`Filter orders: ${status}`));
    await fireEvent.press(screen.getByLabelText("Apply draft filters"));
    expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ documentType: "Order", status }), start: 0,
    }));
    expect(screen.getByRole("tab", { name: "Sales Orders" }).props.accessibilityState.selected).toBe(true);
    expect(screen.queryByRole("tab", { name: "Draft Orders" })).toBeNull();
    if (status === "Draft") expect(screen.queryByLabelText("View sales summary")).toBeNull();
  });

  it("applies draft filters and waits for Apply after Clear without changing document type", async () => {
    const screen = await renderScreen();

    await fireEvent(screen.getByTestId("sales-history-list"), "endReached");
    await waitFor(() =>
      expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({ start: 25 }),
      ),
    );

    await fireEvent.press(screen.getByLabelText("Open invoice filters"));
    await screen.findByLabelText("Set draft invoice");
    await fireEvent.press(screen.getByLabelText("Set draft invoice"));
    await screen.findByText("Draft invoice: SINV-0002");
    await fireEvent.press(screen.getByLabelText("Disable current shift"));
    await waitFor(() =>
      expect(screen.getByText("Draft invoice: SINV-0002")).toBeTruthy(),
    );
    await fireEvent.press(screen.getByLabelText("Apply draft filters"));

    await waitFor(() =>
      expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filters: expect.objectContaining({
            currentShift: false,
            invoice: "SINV-0002",
          }),
          start: 0,
        }),
      ),
    );
    expect(screen.getByLabelText("Open invoice filters").props.accessibilityHint).toBe("1 active filters");

    await fireEvent.press(screen.getByLabelText("Open invoice filters"));
    await screen.findByLabelText("Clear draft filters");
    await fireEvent.press(screen.getByLabelText("Clear draft filters"));
    expect(screen.getByLabelText("Clear draft filters")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Apply draft filters"));
    await waitFor(() =>
      expect(screen.queryByLabelText("Clear draft filters")).toBeNull(),
    );

    await waitFor(() =>
      expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filters: expect.objectContaining({
            currentShift: false,
            documentType: "Invoice",
            invoice: "",
          }),
          start: 0,
        }),
      ),
    );
    expect(screen.getByRole("tab", { name: "Sales Invoices" }).props.accessibilityState).toEqual({
      selected: true,
    });
    expect(screen.queryByText("2 active filters")).toBeNull();
  });

  it("keeps the Sales Orders tab selected when its filters are cleared", async () => {
    const screen = await renderScreen();

    await fireEvent.press(screen.getByRole("tab", { name: "Sales Orders" }));
    await fireEvent.press(screen.getByLabelText("Open invoice filters"));
    await screen.findByLabelText("Clear draft filters");
    await fireEvent.press(screen.getByLabelText("Clear draft filters"));
    expect(screen.getByLabelText("Clear draft filters")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Apply draft filters"));

    expect(screen.queryByLabelText("Clear draft filters")).toBeNull();
    expect(screen.getByRole("tab", { name: "Sales Orders" }).props.accessibilityState).toEqual({
      selected: true,
    });
    expect(mockUsePosInvoiceHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: expect.objectContaining({ documentType: "Order" }),
        start: 0,
      }),
    );
  });

  it("loads held invoices only after the held tab is selected", async () => {
    const screen = await renderScreen();

    expect(mockUsePosHeldInvoices).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );

    fireEvent.press(screen.getByText("Draft Invoices"));

    await waitFor(() =>
      expect(mockUsePosHeldInvoices).toHaveBeenLastCalledWith(
        expect.objectContaining({
          enabled: true,
          posProfile: "POS-001",
        }),
      ),
    );
    expect(screen.getByText("No draft invoices are currently held.")).toBeTruthy();
  });

  it("gives the Filters and Refresh actions modestly larger tap targets", async () => {
    const screen = await renderScreen();
    expect(
      StyleSheet.flatten(screen.getByLabelText("Open invoice filters").props.style),
    ).toMatchObject({ minHeight: 44, paddingHorizontal: 16 });

    fireEvent.press(screen.getByText("Draft Invoices"));
    await waitFor(() =>
      expect(
        StyleSheet.flatten(
          screen.getByLabelText("Refresh held invoices").props.style,
        ),
      ).toMatchObject({ minHeight: 38, paddingHorizontal: 16 }),
    );
  });
});
