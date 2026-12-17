import { cleanup, fireEvent, render } from "@testing-library/react-native";
import * as ReactNative from "react-native";

jest.mock("react-native-safe-area-context", () =>
  require("react-native-safe-area-context/jest/mock").default,
);

jest.mock("react-native-paper", () => ({
  Text: require("react-native").Text,
  Button: ({ children, onPress, disabled, accessibilityLabel }: { children: React.ReactNode; onPress: () => void; disabled?: boolean; accessibilityLabel?: string }) => {
    const { Pressable, Text } = require("react-native");
    return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}><Text>{children}</Text></Pressable>;
  },
}));

const mockUseNetworkStatus = jest.fn();
jest.mock("@/services/NetworkStatusProvider", () => ({
  useNetworkStatus: () => mockUseNetworkStatus(),
}));

const mockUsePosClosingPreview = jest.fn();
jest.mock("@/features/pos/hooks/usePosClosingPreview", () => ({
  usePosClosingPreview: (...args: unknown[]) =>
    mockUsePosClosingPreview(...args),
}));

const mockUseClosePosShift = jest.fn();
jest.mock("@/features/pos/hooks/useClosePosShift", () => ({
  useClosePosShift: () => mockUseClosePosShift(),
}));

jest.mock("@/theme/AppearanceProvider", () => ({
  useAppearance: () => ({
    palette: {
      background: "#ffffff",
      border: "#cccccc",
      error: "#cc2929",
      errorSurface: "#fff0f0",
      onError: "#941f1f",
      onSurface: "#111111",
      onSurfaceMuted: "#666666",
      primary: "#16794c",
      surface: "#ffffff",
    },
  }),
}));

import { PosCloseShiftScreen } from "@/features/pos/screens/PosCloseShiftScreen";

function previewWithSales(count: number) {
  return {
    data: {
      cashier: "cashier@example.com",
      grand_total: count * 10,
      invoice_count: count,
      invoices: Array.from({ length: count }, (_, index) => ({
        customer: `Customer ${index + 1}`,
        doctype: "Sales Invoice",
        grand_total: 10,
        is_return: false,
        name: `ACC-SINV-${String(index + 1).padStart(5, "0")}`,
        posting_date: "2026-09-13",
        posting_time: "10:30:20.000000",
      })),
      net_total: count * 10,
      opening_entry: "POS-OPEN-001",
      payments: [],
      period_end_date: "2026-09-13 12:00:00",
      period_start_date: "2026-09-13 08:00:00",
      pos_profile: "POS-001",
    },
    error: null,
    isLoading: false,
    reload: jest.fn(),
  };
}

describe("PosCloseShiftScreen", () => {
  it("shows submission blockers without hiding totals or allowing closure", async () => {
    const state = previewWithSales(2);
    mockUsePosClosingPreview.mockReturnValue({ ...state, data: { ...state.data, can_close: false, checkout_blockers: [{ name: "INV-FAILED", status: "Failed", error: "Selected batch unavailable" }] } });
    const review = jest.fn();
    const screen = await render(<PosCloseShiftScreen posProfile="POS-001" onReviewInvoice={review} />);
    expect(screen.getByText("Sales needing attention")).toBeTruthy();
    expect(screen.getByText("Selected batch unavailable")).toBeTruthy();
    expect(screen.getByText("Grand total")).toBeTruthy();
    expect(screen.getByLabelText("Close POS shift").props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByText("Review invoice"));
    expect(review).toHaveBeenCalledWith("INV-FAILED");
  });
  const onBackToPos = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "online" });
    mockUsePosClosingPreview.mockReturnValue({
      data: null,
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    mockUseClosePosShift.mockReturnValue({
      clearError: jest.fn(),
      close: jest.fn(),
      error: null,
      isClosing: false,
    });
  });
  afterEach(async () => { jest.restoreAllMocks(); await cleanup(); });

  it.each([768, 1024])("shows the invoice table without a disclosure at width %i", async width => {
    jest.spyOn(ReactNative.Dimensions, "get").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
    mockUsePosClosingPreview.mockReturnValue(previewWithSales(2));
    const screen = await render(<PosCloseShiftScreen posProfile="POS-001" status="OPEN" />);
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByText("ACC-SINV-00001")).toBeTruthy();
    expect(screen.getByText("Date & time")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sales in this shift" })).toBeNull();
  });

  it("keeps missing activity unavailable instead of displaying zero", async () => {
    mockUsePosClosingPreview.mockReturnValue(previewWithSales(0));
    const screen = await render(<PosCloseShiftScreen posProfile="POS-001" />);
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
  });

  it("waits for the active POS Profile before preparing shift closing", async () => {
    const screen = await render(
      <PosCloseShiftScreen onBackToPos={onBackToPos} />,
    );

    expect(
      screen.getByText("Loading POS profile for shift closing…"),
    ).toBeTruthy();
  });

  it("opens the Close Shift workspace without a redundant back action", async () => {
    const screen = await render(
      <PosCloseShiftScreen onBackToPos={onBackToPos} posProfile="POS-001" />,
    );

    expect(screen.getByText("Shift overview")).toBeTruthy();
    expect(
      screen.getByText("POS-001"),
    ).toBeTruthy();

    expect(screen.queryByRole("button", { name: "Back to POS" })).toBeNull();
    expect(onBackToPos).not.toHaveBeenCalled();
  });

  it("shows the fresh server closing preview and refreshes it", async () => {
    const reload = jest.fn();
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 580,
        invoice_count: 2,
        net_total: 500,
        opening_entry: "POS-OPEN-001",
        payments: [],
        period_end_date: "2026-09-13 10:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload,
    });
    const screen = await render(
      <PosCloseShiftScreen
        currency="KES"
        onBackToPos={onBackToPos}
        posProfile="POS-001"
      />,
    );

    expect(mockUsePosClosingPreview).toHaveBeenCalledWith("POS-001");
    expect(screen.getAllByText("2")[0]).toBeTruthy();
    expect(screen.getByText("KES 500.00")).toBeTruthy();
    expect(screen.getByText("KES 580.00")).toBeTruthy();

    await fireEvent.press(
      screen.getByRole("button", { name: "Refresh shift totals" }),
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("shows server-calculated shift payment activity when the preview supplies it", async () => {
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 580,
        invoice_count: 2,
        net_total: 500,
        opening_entry: "POS-OPEN-001",
        payment_activity: {
          cash_received: 340,
          credit_outstanding: 80,
          credit_sales: 100,
          customer_advances: 30,
          outstanding_invoice_payments: 40,
          reconciled_existing_credits: 10,
          sales_collected: 270,
        },
        payments: [],
        period_end_date: "2026-09-13 10:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen
        currency="KES"
        onBackToPos={onBackToPos}
        posProfile="POS-001"
      />,
    );

    expect(screen.getByText("Payment activity")).toBeTruthy();
    expect(screen.queryByText("Credit sales")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Credit activity" }));
    expect(
      screen.getByText(
        "Credit sales count as sales; only deposits count as collections. Reconciled credits are allocations, not new receipts.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Checkout collections")).toBeTruthy();
    expect(screen.getByText("Credit sales")).toBeTruthy();
    expect(screen.getByText("Credit outstanding")).toBeTruthy();
    expect(screen.getByText("Old invoice payments")).toBeTruthy();
    expect(screen.getByText("Customer advances")).toBeTruthy();
    expect(screen.getByText("Credits reconciled")).toBeTruthy();
    expect(screen.getByText("Cash received")).toBeTruthy();
    expect(screen.getByText("KES 270.00")).toBeTruthy();
    expect(screen.getByText("KES 340.00")).toBeTruthy();
  });

  it("shows the server sales audit as mobile cards, including returns", async () => {
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 450,
        invoice_count: 2,
        invoices: [
          {
            customer: "ABC Corp",
            doctype: "Sales Invoice",
            grand_total: 500,
            is_return: false,
            name: "ACC-SINV-00001",
            posting_date: "2026-09-13",
            posting_time: "10:30:20.000000",
          },
          {
            customer: null,
            doctype: "Sales Invoice",
            grand_total: -50,
            is_return: true,
            name: "ACC-SINV-00002",
            posting_date: "2026-09-13",
            posting_time: "11:00:00.000000",
          },
        ],
        net_total: 400,
        opening_entry: "POS-OPEN-001",
        payments: [],
        period_end_date: "2026-09-13 12:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen
        currency="KES"
        onBackToPos={onBackToPos}
        posProfile="POS-001"
      />,
    );

    expect(screen.getByText("Sales in this shift")).toBeTruthy();
    expect(screen.queryByText("ACC-SINV-00001")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Sales in this shift" }));
    expect(screen.getByText("ACC-SINV-00001")).toBeTruthy();
    expect(screen.getByText("ABC Corp")).toBeTruthy();
    expect(screen.getByText("13/09/2026 · 10:30")).toBeTruthy();
    expect(screen.getByText("KES 500.00")).toBeTruthy();
    expect(screen.getByText("ACC-SINV-00002 · Return")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.getByText("-KES 50.00")).toBeTruthy();
  });

  it.each([6, 100])(
    "keeps all %i sales available in the expandable section",
    async (count) => {
      mockUsePosClosingPreview.mockReturnValue(previewWithSales(count));
      const screen = await render(
        <PosCloseShiftScreen posProfile="POS-001" />,
      );

      expect(screen.queryByText("ACC-SINV-00001")).toBeNull();
      await fireEvent.press(screen.getByRole("button", { name: "Sales in this shift" }));
      expect(
        screen.getByText(`ACC-SINV-${String(count).padStart(5, "0")}`),
      ).toBeTruthy();
    },
  );

  it("shows up to five sales without an inner scroller", async () => {
    mockUsePosClosingPreview.mockReturnValue(previewWithSales(5));
    const screen = await render(<PosCloseShiftScreen posProfile="POS-001" />);

    await fireEvent.press(screen.getByRole("button", { name: "Sales in this shift" }));
    expect(screen.queryByTestId("shift-sales-scroll")).toBeNull();
    expect(screen.getByText("ACC-SINV-00005")).toBeTruthy();
  });

  it("shows the shift-sales empty state when the server has no submitted invoices", async () => {
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 0,
        invoice_count: 0,
        invoices: [],
        net_total: 0,
        opening_entry: "POS-OPEN-001",
        payments: [],
        period_end_date: "2026-09-13 12:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen onBackToPos={onBackToPos} posProfile="POS-001" />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Sales in this shift" }));
    expect(
      screen.getByText(
        "No submitted invoices in this shift yet.",
      ),
    ).toBeTruthy();
  });

  it("pre-fills each payment count and calculates its live difference", async () => {
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 580,
        invoice_count: 2,
        net_total: 500,
        opening_entry: "POS-OPEN-001",
        payments: [
          {
            closing_amount: 100,
            difference: 0,
            expected_amount: 100,
            mode_of_payment: "Cash",
            opening_amount: 0,
          },
          {
            closing_amount: 0,
            difference: 0,
            expected_amount: 0,
            mode_of_payment: "Card",
            opening_amount: 0,
          },
        ],
        period_end_date: "2026-09-13 10:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen
        currency="KES"
        onBackToPos={onBackToPos}
        posProfile="POS-001"
      />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Close POS shift" }));
    expect(screen.getByText("Closing balances")).toBeTruthy();
    expect(screen.getByLabelText("Counted amount Cash").props.value).toBe(
      "100",
    );
    expect(screen.getByLabelText("Counted amount Card").props.value).toBe("0");
    expect(screen.getAllByText(/Matched/)).toHaveLength(2);

    await fireEvent.changeText(
      screen.getByLabelText("Counted amount Cash"),
      "80.5",
    );

    expect(screen.getByLabelText("Counted amount Cash").props.value).toBe(
      "80.5",
    );
    expect(screen.getByText(/19.50 short/)).toBeTruthy();
    expect(screen.getByText("This ends your shift.")).toBeTruthy();
    expect(screen.getByText("Total counted")).toBeTruthy();
    expect(screen.getByText(/^KES\s*80\.50$/)).toBeTruthy();
    expect(screen.getByText(/^-KES\s*19\.50$/)).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText("Counted amount Cash"),
      "1200.50",
    );
    expect(screen.getByLabelText("Counted amount Cash").props.value).toBe(
      "1,200.50",
    );
    expect(screen.getByText(/1,100.50 over/)).toBeTruthy();
  });

  it("requires a valid non-negative count before showing the confirmation review", async () => {
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 580,
        invoice_count: 2,
        net_total: 500,
        opening_entry: "POS-OPEN-001",
        payments: [
          {
            closing_amount: 100,
            difference: 0,
            expected_amount: 100,
            mode_of_payment: "Cash",
            opening_amount: 0,
          },
        ],
        period_end_date: "2026-09-13 10:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen
        currency="KES"
        onBackToPos={onBackToPos}
        posProfile="POS-001"
      />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Close POS shift" }));
    await fireEvent.changeText(
      screen.getByLabelText("Counted amount Cash"),
      "",
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Close POS Shift" }),
    );
    expect(screen.getByText("Enter a counted amount for Cash.")).toBeTruthy();
    expect(
      screen.queryByText(
        "Confirm the totals below before closing this POS shift.",
      ),
    ).toBeNull();

    await fireEvent.changeText(
      screen.getByLabelText("Counted amount Cash"),
      "-5",
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Close POS Shift" }),
    );
    expect(
      screen.getByText("Enter a valid counted amount for Cash."),
    ).toBeTruthy();
  });

  it("opens a themed review with the validated totals and counts", async () => {
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 580,
        invoice_count: 2,
        net_total: 500,
        opening_entry: "POS-OPEN-001",
        payments: [
          {
            closing_amount: 100,
            difference: 0,
            expected_amount: 100,
            mode_of_payment: "Cash",
            opening_amount: 0,
          },
        ],
        period_end_date: "2026-09-13 10:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen
        currency="KES"
        onBackToPos={onBackToPos}
        posProfile="POS-001"
      />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Close POS shift" }));
    await fireEvent.changeText(
      screen.getByLabelText("Counted amount Cash"),
      "90",
    );
    expect(screen.getByText(/10.00 short/)).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Cancel closing POS shift" }),
    );
    expect(screen.queryByText("Closing balances")).toBeNull();
  });

  it("submits reviewed balances and hands the closed session to the workspace", async () => {
    const close = jest.fn().mockResolvedValue({
      name: "POS-CLOSE-001",
      session: {
        has_opening_entry: false,
        opening_entry: null,
        ready: false,
        status: "OPENING_REQUIRED",
      },
    });
    const onShiftClosed = jest.fn();
    mockUseClosePosShift.mockReturnValue({
      clearError: jest.fn(),
      close,
      error: null,
      isClosing: false,
    });
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 580,
        invoice_count: 2,
        net_total: 500,
        opening_entry: "POS-OPEN-001",
        payments: [
          {
            closing_amount: 100,
            difference: 0,
            expected_amount: 100,
            mode_of_payment: "Cash",
            opening_amount: 0,
          },
          {
            closing_amount: 40,
            difference: 0,
            expected_amount: 40,
            mode_of_payment: "Card",
            opening_amount: 0,
          },
        ],
        period_end_date: "2026-09-13 10:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen
        onBackToPos={onBackToPos}
        onShiftClosed={onShiftClosed}
        posProfile="POS-001"
      />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Close POS shift" }));
    await fireEvent.changeText(
      screen.getByLabelText("Counted amount Cash"),
      "80.50",
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Close POS Shift" }),
    );

    expect(close).toHaveBeenCalledWith({
      closingBalances: [
        { closing_amount: 80.5, mode_of_payment: "Cash" },
        { closing_amount: 40, mode_of_payment: "Card" },
      ],
      posProfile: "POS-001",
    });
    expect(onShiftClosed).toHaveBeenCalledWith({
      has_opening_entry: false,
      opening_entry: null,
      ready: false,
      status: "OPENING_REQUIRED",
    });
  });

  it("keeps a failed close visible while allowing the server request to be retried offline", async () => {
    const closeShiftState = {
      clearError: jest.fn(),
      close: jest.fn().mockResolvedValue(null),
      error: null as string | null,
      isClosing: false,
    };
    mockUseClosePosShift.mockImplementation(() => closeShiftState);
    mockUsePosClosingPreview.mockReturnValue({
      data: {
        cashier: "cashier@example.com",
        grand_total: 100,
        invoice_count: 1,
        net_total: 100,
        opening_entry: "POS-OPEN-001",
        payments: [
          {
            closing_amount: 100,
            difference: 0,
            expected_amount: 100,
            mode_of_payment: "Cash",
            opening_amount: 0,
          },
        ],
        period_end_date: "2026-09-13 10:00:00",
        period_start_date: "2026-09-13 08:00:00",
        pos_profile: "POS-001",
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCloseShiftScreen onBackToPos={onBackToPos} posProfile="POS-001" />,
    );

    await fireEvent.press(
      screen.getByRole("button", { name: "Close POS shift" }),
    );
    closeShiftState.error = "The server rejected the closing balance.";
    closeShiftState.isClosing = true;
    await fireEvent.changeText(
      screen.getByLabelText("Counted amount Cash"),
      "99",
    );

    expect(
      screen.getByText("The server rejected the closing balance."),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Close POS Shift", disabled: true }),
    ).toBeTruthy();

    closeShiftState.isClosing = false;
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    await screen.rerender(<PosCloseShiftScreen onBackToPos={onBackToPos} posProfile="POS-001" />);

    expect(
      screen.getByRole("button", { name: "Close POS Shift", disabled: false }),
    ).toBeTruthy();
  });

  it("does not block the close workspace while offline", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline" });
    const screen = await render(
      <PosCloseShiftScreen onBackToPos={onBackToPos} posProfile="POS-001" />,
    );

    expect(
      screen.queryByText("Reconnect to the server before closing this shift."),
    ).toBeNull();
  });

  it("shows a preview error and allows the cashier to retry", async () => {
    const reload = jest.fn();
    mockUsePosClosingPreview.mockReturnValue({
      data: null,
      error: "No open POS session was found.",
      isLoading: false,
      reload,
    });
    const screen = await render(
      <PosCloseShiftScreen onBackToPos={onBackToPos} posProfile="POS-001" />,
    );

    expect(screen.getByText("No open POS session was found.")).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Retry closing preview" }),
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
