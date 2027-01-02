import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { lightPalette } from "@/theme/tokens";
import type { ComponentProps } from "react";

jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);

jest.mock("react-native-paper", () => ({
  Text: require("react-native").Text,
}));

jest.mock("@react-native-community/datetimepicker", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: (props: object) => (
      <View accessibilityLabel="Credit sale date picker" {...props} />
    ),
  };
});

jest.mock("@/features/pos/hooks/usePosBootstrap", () => ({
  usePosBootstrap: jest.fn(),
}));

jest.mock("@/services/NetworkStatusProvider", () => ({
  useNetworkStatus: () => ({ connectionStatus: "online" }),
}));

const mockToastError = jest.fn();
jest.mock("@/components/feedback/ToastProvider", () => {
  const toast = { error: (...args: unknown[]) => mockToastError(...args) };
  return { useToast: () => toast };
});

jest.mock("@/features/pos/hooks/usePosCheckout", () => ({
  usePosCheckoutPreview: jest.fn(),
  useSubmitPosCheckout: jest.fn(),
}));

jest.mock("@/features/pos/hooks/usePosCustomerLoyalty", () => ({
  usePosCustomerLoyalty: jest.fn(),
}));

jest.mock("@/features/pos/hooks/useGatewayPayment", () => ({
  useGatewayPayment: jest.fn(),
}));

jest.mock("@/features/pos/hooks/useGatewayPaymentRealtime", () => ({
  useGatewayPaymentRealtime: jest.fn(),
}));

import { usePosBootstrap } from "@/features/pos/hooks/usePosBootstrap";
import { usePosCustomerLoyalty } from "@/features/pos/hooks/usePosCustomerLoyalty";
import { useGatewayPayment } from "@/features/pos/hooks/useGatewayPayment";
import { useGatewayPaymentRealtime } from "@/features/pos/hooks/useGatewayPaymentRealtime";
import {
  usePosCheckoutPreview,
  useSubmitPosCheckout,
} from "@/features/pos/hooks/usePosCheckout";
import { PosCheckoutScreen as ActualPosCheckoutScreen } from "@/features/pos/screens/PosCheckoutScreen";

type CheckoutProps = ComponentProps<typeof ActualPosCheckoutScreen>;

function PosCheckoutScreen(
  props: Omit<CheckoutProps, "transactionReady"> & { transactionReady?: boolean },
) {
  const { transactionReady = true, ...rest } = props;
  return <ActualPosCheckoutScreen {...rest} transactionReady={transactionReady} />;
}

const mockUsePosBootstrap = jest.mocked(usePosBootstrap);
const mockUsePosCustomerLoyalty = jest.mocked(usePosCustomerLoyalty);
const mockUsePosCheckoutPreview = jest.mocked(usePosCheckoutPreview);
const mockUseSubmitPosCheckout = jest.mocked(useSubmitPosCheckout);
const mockUseGatewayPayment = jest.mocked(useGatewayPayment);
const mockUseGatewayPaymentRealtime = jest.mocked(useGatewayPaymentRealtime);
const clearError = jest.fn();
const submit = jest.fn();
const onComplete = jest.fn();

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

describe("PosCheckoutScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ default: true, mode_of_payment: "Cash" }],
        pos_profile: { allow_credit_sales: true, name: "POS-001" },
        pos_session: { has_opening_entry: true, ready: true, status: "OPEN" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    mockUsePosCheckoutPreview.mockReturnValue({
      data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: null,
      isLoading: false,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    mockUsePosCustomerLoyalty.mockReturnValue({
      data: null,
      error: null,
      isLoading: false,
    });
    mockUseSubmitPosCheckout.mockReturnValue({
      clearError,
      error: null,
      isRequiredFieldError: false,
      isSubmitting: false,
      salespersonTokenExpired: false,
      submit,
      workflowError: null,
    });
    mockUseGatewayPayment.mockReturnValue({
      attachC2B: jest.fn(),
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus: jest.fn(),
      initiate: jest.fn(),
      isWorking: false,
      resolveCustomerPhone: jest.fn(),
      searchC2B: jest.fn(),
    });
    mockUseGatewayPaymentRealtime.mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await cleanup();
  });

  it("submits an invoice on one tap without a confirmation popup", async () => {
    submit.mockResolvedValue({ doctype: "Sales Invoice", name: "SINV-0001" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    expect(screen.queryByLabelText("Customer Tax ID")).toBeNull();
    expect(screen.getByLabelText("Cash amount")).toBeTruthy();
    expect(screen.getByLabelText("Allocate all to Cash")).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByLabelText("Cash amount").parent?.parent?.props.style).flexDirection).toBe("row");
    expect(StyleSheet.flatten(screen.getByLabelText("Cash amount").parent?.props.style).flex).toBe(7);
    expect(StyleSheet.flatten(screen.getByLabelText("Allocate all to Cash").props.style).flex).toBe(3);
    expect(screen.queryByText("Fully allocated")).toBeNull();
    expect(screen.queryByText(/Default/)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: "CUST-001",
          orderType: "Invoice",
          payments: [{ amount: 116, mode_of_payment: "Cash" }],
          posProfile: "POS-001",
        }),
      ),
    );
    await waitFor(() =>
      expect(onComplete).toHaveBeenCalledWith({
        doctype: "Sales Invoice",
        name: "SINV-0001",
      }),
    );
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Confirm submission of sales invoice/)).toBeNull();
    expect(screen.queryByLabelText("View submitted sales invoice")).toBeNull();
  });

  it("confirms clearing checkout and keeps the transaction until confirmation", async () => {
    const clear = jest.fn().mockResolvedValue(undefined);
    const screen = await render(<PosCheckoutScreen currency="KES" items={[]}
      onBack={jest.fn()} onClear={clear} onComplete={onComplete}
      orderType="Invoice" subtotal={100} saleCustomer={null} />);
    await fireEvent.press(screen.getByLabelText("Clear checkout"));
    expect(clear).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Cancel clear cart"));
    expect(clear).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Clear checkout"));
    await fireEvent.press(screen.getByLabelText("Confirm clear cart"));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    expect(submit).not.toHaveBeenCalled();
  });

  it("shows server-required fields in a toast without an inline duplicate", async () => {
    const message = "Shipping address is required. Select one in the cart and try again.";
    mockUseSubmitPosCheckout.mockReturnValue({
      clearError,
      error: message,
      isRequiredFieldError: true,
      isSubmitting: false,
      salespersonTokenExpired: false,
      submit,
      workflowError: null,
    });

    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[{
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 100,
          uom: "Nos",
        }]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    expect(mockToastError).toHaveBeenCalledWith(
      message,
      expect.objectContaining({ title: "Checkout needs attention" }),
    );
    expect(screen.queryByText(message)).toBeNull();
  });

  it("blocks submission during shift closure and waits for a fresh preview after reopening", async () => {
    const props = {
      currency: "KES",
      items: [{
        allow_negative_stock: false,
        available_qty: 4,
        is_stock_item: true,
        item_code: "ITEM-001",
        item_name: "Stock item",
        qty: 1,
        rate: 100,
        uom: "Nos",
      }],
      onBack: jest.fn(),
      onComplete,
      orderType: "Invoice" as const,
      saleCustomer: { customer: "CUST-001", customerName: "ABC Corps" },
      subtotal: 100,
    };
    const screen = await render(<PosCheckoutScreen {...props} transactionReady />);
    expect(screen.getByLabelText("Complete sale").props.accessibilityState.disabled).toBe(false);
    await screen.rerender(<PosCheckoutScreen {...props} transactionReady={false} />);
    expect(screen.getByLabelText("Complete sale").props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    expect(submit).not.toHaveBeenCalled();

    mockUsePosCheckoutPreview.mockReturnValue({
      data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: null,
      isLoading: true,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    await screen.rerender(<PosCheckoutScreen {...props} transactionReady />);
    expect(screen.getByLabelText("Complete sale").props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    expect(submit).not.toHaveBeenCalled();

    mockUsePosCheckoutPreview.mockReturnValue({
      data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: null,
      isLoading: false,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    await screen.rerender(<PosCheckoutScreen {...props} transactionReady />);
    expect(submit).not.toHaveBeenCalled();
    submit.mockResolvedValue({ doctype: "Sales Invoice", name: "SINV-0002" });
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  });

  it("does not leave a success popup after an invoice completes", async () => {
    submit.mockResolvedValue({ doctype: "Sales Invoice", name: "SINV-0001" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Complete sale"));
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Sales invoice SINV-0001 submitted.")).toBeNull();
  });

  it("prevents a rapid second submission and keeps checkout after a failed attempt", async () => {
    let finishSubmit: ((result: null) => void) | undefined;
    submit.mockImplementationOnce(
      () => new Promise((resolve) => { finishSubmit = resolve; }),
    );
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[{
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 100,
          uom: "Nos",
        }]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Complete sale"));
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => { finishSubmit?.(null); });
    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.getByText("Invoice summary")).toBeTruthy();
  });

  it("labels a pending order submission without a confirmation dialog", async () => {
    mockUseSubmitPosCheckout.mockReturnValue({
      clearError,
      error: null,
      isRequiredFieldError: false,
      isSubmitting: true,
      salespersonTokenExpired: false,
      submit,
      workflowError: null,
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[{
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 100,
          uom: "Nos",
        }]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    expect(screen.getAllByText("Submitting sales order…").length).toBeGreaterThan(0);
    expect(StyleSheet.flatten(screen.getByLabelText("Sale submission progress").props.style)).toMatchObject({
      backgroundColor: "#F6F7F8",
      minWidth: 240,
    });
    expect(screen.queryByText(/Confirm submission of sales order/)).toBeNull();
    expect(screen.queryByLabelText("Clear checkout")).toBeNull();
    expect(screen.queryByLabelText("Hold checkout")).toBeNull();
    expect(screen.getByLabelText("Complete Order").props.accessibilityState.disabled).toBe(true);
  });

  it("holds the active invoice from checkout and returns to the catalogue", async () => {
    const onBack = jest.fn();
    const onHold = jest.fn().mockResolvedValue({ name: "HOLD-0001" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 2,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={onBack}
        onComplete={onComplete}
        onHold={onHold}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={200}
      />,
    );

    const holdButton = screen.getByLabelText("Hold checkout");
    const completeButton = screen.getByLabelText("Complete sale");
    expect(holdButton.parent?.parent).toBe(completeButton.parent);
    expect(
      within(screen.getByTestId("checkout-actions")).getByLabelText(
        "Hold checkout",
      ),
    ).toBe(holdButton);
    expect(
      within(screen.getByTestId("checkout-actions")).getByLabelText(
        "Complete sale",
      ),
    ).toBe(completeButton);
    expect(screen.getByText("Complete sale")).toBeTruthy();
    expect(screen.queryByText(/Complete sale ·/)).toBeNull();
    expect(screen.queryByLabelText("Clear checkout")).toBeNull();

    await fireEvent.press(holdButton);

    await waitFor(() => expect(onHold).toHaveBeenCalledTimes(1));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("blocks checkout with the configured field label when a required checkout field is empty", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ default: true, mode_of_payment: "Cash" }],
        pos_profile: {
          checkout_fields: [
            {
              doctype: "Sales Invoice",
              fieldname: "custom_purchase_order",
              fieldtype: "Data",
              label: "Purchase order",
              required: true,
            },
          ],
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    const submitButton = screen.getByLabelText("Complete sale");
    expect(submitButton.props.accessibilityState).toEqual({ disabled: false });
    await fireEvent.press(submitButton);
    expect(screen.getByText("This field is required.")).toBeTruthy();
    expect(
      screen.getByText("Purchase order is required before checkout."),
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText("Purchase order"),
      "PO-001",
    );
    expect(screen.getByLabelText("Complete sale").props.accessibilityState).toEqual({
      disabled: false,
    });
    expect(
      screen.queryByLabelText("Confirm sales invoice submission"),
    ).toBeNull();
  });

  it("returns a queued invoice without a success popup", async () => {
    submit.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-QUEUE-001",
      queue_status: "Queued",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(onComplete).toHaveBeenCalledWith({
        doctype: "Sales Invoice",
        name: "SINV-QUEUE-001",
        queue_status: "Queued",
      }),
    );
    expect(screen.queryByText("Sales invoice SINV-QUEUE-001 is queued.")).toBeNull();
  });

  it("validates a loyalty redemption through the cart preview and recalculates the payment", async () => {
    submit.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-LOYALTY-001",
    });
    const previewLoyalty = jest.fn().mockImplementation((points: number) =>
      Promise.resolve({
        items: [],
        loyalty_amount: points ? 20 : 0,
        loyalty_points: points,
        totals: { grand_total: 116, net_total: 100 },
      }),
    );
    mockUsePosCustomerLoyalty.mockReturnValue({
      data: {
        conversion_factor: 2,
        currency: "KES",
        enrolled: true,
        points: 60,
        redemption_value: 120,
      },
      error: null,
      isLoading: false,
    });
    mockUsePosCheckoutPreview.mockImplementation((input) => ({
      data: {
        items: [],
        loyalty_amount: input?.loyaltyPoints ? 20 : 0,
        loyalty_points: input?.loyaltyPoints || 0,
        totals: { grand_total: 116, net_total: 100 },
      },
      error: null,
      isLoading: false,
      revalidate: jest.fn(),
      previewLoyalty,
    }));
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    expect(screen.getByText("60 points available · KES 120.00")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText("Loyalty points to redeem"),
      "10",
    );
    await fireEvent.press(screen.getByLabelText("Apply loyalty points"));

    await waitFor(() => expect(previewLoyalty).toHaveBeenCalledWith(10));
    await waitFor(() =>
      expect(screen.getByText("Applied: 10 points · KES 20.00")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Cash amount").props.value).toBe("96.00"),
    );
    const invoiceCashAmount = screen.getByLabelText("Cash amount");
    expect(invoiceCashAmount.parent?.parent?.children[0]).toBe(
      invoiceCashAmount.parent,
    );
    expect(invoiceCashAmount.parent?.parent?.children[1]).toBe(
      screen.getByLabelText("Allocate all to Cash"),
    );
    expect(screen.getByText("Total payable")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Complete sale"));
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          loyaltyPoints: 10,
          payments: [{ amount: 96, mode_of_payment: "Cash" }],
        }),
      ),
    );

    await fireEvent.press(screen.getByLabelText("Remove loyalty redemption"));
    await waitFor(() => expect(previewLoyalty).toHaveBeenCalledWith(0));
    await waitFor(() =>
      expect(screen.queryByLabelText("Remove loyalty redemption")).toBeNull(),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Cash amount").props.value).toBe("116.00"),
    );
  });

  it("shows a Tax ID field only for a walk-in customer and submits its trimmed value", async () => {
    submit.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-TAX-001",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{
          customer: "CUST-WALKIN",
          customerName: "Walk-in customer",
          isWalkin: true,
          taxId: "P012345678X",
        }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Additional invoice details"));
    expect(screen.getByLabelText("Customer Tax ID").props.placeholder).toBe(
      "P012345678X",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Customer Tax ID"),
      "  A123456789Z  ",
    );
    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({ taxId: "A123456789Z" }),
      ),
    );
  });

  it("does not submit a configured Tax ID placeholder as cashier input", async () => {
    submit.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-TAX-PLACEHOLDER-001",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{
          customer: "CUST-WALKIN",
          customerName: "Walk-in customer",
          isWalkin: true,
          taxId: "P012345678X",
        }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Additional invoice details"));
    const taxIdInput = screen.getByLabelText("Customer Tax ID");
    expect(taxIdInput.props.placeholder).toBe("P012345678X");
    expect(taxIdInput.props.value).toBe("");

    await fireEvent.press(screen.getByLabelText("Complete sale"));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0].taxId).toBeUndefined();
  });

  it("supports a walk-in Tax ID on a Sales Order", async () => {
    submit.mockResolvedValue({
      doctype: "Sales Order",
      name: "SO-TAX-001",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{
          customer: "CUST-WALKIN",
          customerName: "Walk-in customer",
          isWalkin: true,
        }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Additional invoice details"));
    expect(screen.getByLabelText("Customer Tax ID")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText("Customer Tax ID"),
      "  A123456789Z  ",
    );
    await fireEvent.press(screen.getByLabelText("Complete Order"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({ taxId: "A123456789Z" }),
      ),
    );
  });

  it("applies an editable delivery charge through the parent cart when Apply is pressed", async () => {
    const applyDeliveryCharge = jest.fn().mockResolvedValue({
      items: [],
      taxes: [],
      totals: { grand_total: 141, net_total: 125 },
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ default: true, mode_of_payment: "Cash" }],
        pos_profile: {
          allow_delivery_charge_change: true,
          allow_delivery_charges: true,
          delivery_charge_item: "DELIVERY",
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onApplyDeliveryCharge={applyDeliveryCharge}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Additional invoice details"));
    expect(screen.getByText("Add delivery charges")).toBeTruthy();
    expect(screen.getByLabelText("Apply delivery charge")).toBeTruthy();
    expect(screen.queryByText("Optional")).toBeNull();
    expect(screen.getByLabelText("Delivery charge amount").props.editable).toBe(true);
    await fireEvent.changeText(
      screen.getByLabelText("Delivery charge amount"),
      "25",
    );
    expect(
      screen.getByLabelText("Complete sale").props.accessibilityState.disabled,
    ).toBe(true);
    expect(applyDeliveryCharge).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Apply delivery charge"));
    await waitFor(() =>
      expect(applyDeliveryCharge).toHaveBeenCalledWith("DELIVERY", 25),
    );
  });

  it("shows the current cart charge without an editable field when rate changes are disabled", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ default: true, mode_of_payment: "Cash" }],
        pos_profile: {
          allow_delivery_charge_change: false,
          allow_delivery_charges: true,
          delivery_charge_item: "DELIVERY",
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[{
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: false,
          item_code: "DELIVERY",
          item_name: "Delivery charge",
          qty: 1,
          rate: 55,
          uom: "Nos",
        }]}
        onApplyDeliveryCharge={jest.fn()}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={55}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Additional invoice details"));
    expect(screen.getByText("Add delivery charges")).toBeTruthy();
    expect(screen.getByLabelText("Delivery charge amount").props).toMatchObject({
      editable: false,
      value: "55.00",
    });
    expect(
      screen.getByLabelText("Apply delivery charge").props.accessibilityState.disabled,
    ).toBe(true);
    expect(screen.queryByText("Optional")).toBeNull();
  });

  it("passes the active salesperson token into the final checkout request", async () => {
    submit.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-PIN-001",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        salesperson={{
          displayName: "Alex Cashier",
          expiresAt: Date.now() + 60_000,
          name: "SP-001",
          token: "server-issued-token",
        }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          salesperson: "SP-001",
          salespersonToken: "server-issued-token",
        }),
      ),
    );
  });

  it("submits the invoice shipping address selected in the cart without a checkout picker", async () => {
    submit.mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-SHIP-001",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        shippingAddressName="ADDR-002"
        subtotal={100}
      />,
    );

    expect(screen.queryByLabelText("Choose shipping address")).toBeNull();
    expect(screen.queryByLabelText("Search shipping addresses")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Complete sale"));
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({ shippingAddressName: "ADDR-002" }),
      ),
    );
  });

  it("submits the Sales Order shipping address selected in the cart without a checkout picker", async () => {
    submit.mockResolvedValue({ doctype: "Sales Order", name: "SO-SHIP-001" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        shippingAddressName="ADDR-002"
        subtotal={100}
      />,
    );

    expect(screen.queryByLabelText("Choose shipping address")).toBeNull();
    expect(screen.queryByLabelText("Search shipping addresses")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Complete Order"));
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({ shippingAddressName: "ADDR-002" }),
      ),
    );
  });

  it("shows a blocking spinner without unmounting checkout while submitting", async () => {
    submit.mockReturnValue(new Promise(() => undefined));
    const props = {
      currency: "KES",
      items: [
        {
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 100,
          uom: "Nos",
        },
      ],
      onBack: jest.fn(),
      onComplete,
      orderType: "Invoice" as const,
      saleCustomer: { customer: "CUST-001", customerName: "ABC Corps" },
      subtotal: 100,
    };
    const screen = await render(<PosCheckoutScreen {...props} />);

    await fireEvent.press(screen.getByLabelText("Complete sale"));

    mockUseSubmitPosCheckout.mockReturnValue({
      clearError,
      error: null,
      isRequiredFieldError: false,
      isSubmitting: true,
      salespersonTokenExpired: false,
      submit,
      workflowError: null,
    });
    await screen.rerender(<PosCheckoutScreen {...props} />);

    expect(screen.getAllByText("Submitting sales invoice…").length).toBeGreaterThan(0);
    expect(StyleSheet.flatten(screen.getByLabelText("Sale submission progress").props.style)).toMatchObject({
      backgroundColor: "#F6F7F8",
      minWidth: 240,
    });
    expect(screen.getByText("Invoice summary")).toBeTruthy();
    expect(screen.getByLabelText("Complete sale").props.accessibilityState.disabled).toBe(true);
    expect(screen.queryByLabelText("Cancel sale submission")).toBeNull();
  });

  it("keeps the checkout form mounted during background preview revalidation", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ default: true, mode_of_payment: "Cash" }],
        pos_profile: {
          allow_credit_sales: true,
          checkout_fields: [
            {
              doctype: "Sales Invoice",
              fieldname: "customer_note",
              fieldtype: "Data",
              label: "Customer note",
            },
          ],
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    mockUsePosCheckoutPreview.mockReturnValue({
      data: {
        items: [
          {
            amount: 100,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            row_name: "row-1",
          },
        ],
        totals: { grand_total: 116, net_total: 100 },
      },
      error: null,
      isLoading: true,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[{
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 100,
          uom: "Nos",
        }]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Additional invoice details"));
    const note = screen.getByLabelText("Customer note");
    await fireEvent.changeText(note, "Keep this value");
    expect(screen.queryByText("Confirming current prices and stock…")).toBeNull();
    expect(screen.getByLabelText("Complete sale")).toBeTruthy();
    expect(screen.getByDisplayValue("Keep this value")).toBeTruthy();
  });

  it("shows payment fields before the first preview but blocks payment and submission until validated", async () => {
    mockUsePosCheckoutPreview.mockReturnValue({ data: null, error: null, isLoading: true, revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn() });
    const props = { currency: "KES", items: [{ allow_negative_stock: false, available_qty: 4,
      is_stock_item: true, item_code: "ITEM-001", item_name: "Stock item", qty: 1, rate: 100, uom: "Nos" }],
      onBack: jest.fn(), onComplete, orderType: "Invoice" as const,
      saleCustomer: { customer: "CUST-001", customerName: "ABC Corps" }, subtotal: 100 };
    const screen = await render(<PosCheckoutScreen {...props} />);
    expect(screen.getByText("Estimated total")).toBeTruthy();
    expect(screen.getByTestId("checkout-payment-methods")).toBeTruthy();
    expect(screen.getByLabelText("Complete sale").props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    expect(submit).not.toHaveBeenCalled();
    mockUsePosCheckoutPreview.mockReturnValue({ data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: null, isLoading: false, revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn() });
    await screen.rerender(<PosCheckoutScreen {...props} />);
    expect(screen.queryByText("Estimated total")).toBeNull();
    expect(screen.getByLabelText("Complete sale").props.accessibilityState.disabled).toBe(false);
  });

  it("blocks submission during preview revalidation and allows it after success", async () => {
    mockUsePosCheckoutPreview.mockReturnValue({
      data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: null,
      isLoading: true,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    const props = {
      currency: "KES",
      items: [
        {
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 1,
          rate: 100,
          uom: "Nos",
        },
      ],
      onBack: jest.fn(),
      onComplete,
      orderType: "Invoice" as const,
      saleCustomer: { customer: "CUST-001", customerName: "ABC Corps" },
      subtotal: 100,
    };
    const screen = await render(<PosCheckoutScreen {...props} />);

    expect(screen.getByLabelText("Complete sale").props.accessibilityState).toEqual({
      disabled: true,
    });
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    expect(submit).not.toHaveBeenCalled();

    mockUsePosCheckoutPreview.mockReturnValue({
      data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: null,
      isLoading: false,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    await screen.rerender(<PosCheckoutScreen {...props} />);
    expect(screen.getByLabelText("Complete sale").props.accessibilityState).toEqual({
      disabled: false,
    });
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    await waitFor(() => expect(submit).toHaveBeenCalled());

    mockUsePosCheckoutPreview.mockReturnValue({
      data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: "Connection interrupted",
      isLoading: false,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    await screen.rerender(<PosCheckoutScreen {...props} />);
    expect(screen.getByLabelText("Complete sale").props.accessibilityState).toEqual({
      disabled: true,
    });
  });

  it("sends the selected credit sale due date and clears old submission errors", async () => {
    submit.mockResolvedValue({ doctype: "Sales Invoice", name: "SINV-0002" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent(
      screen.getByLabelText("Enable credit sale"),
      "valueChange",
      true,
    );
    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          dueDate: localDateString(),
          isCreditSale: true,
          payments: [],
        }),
      ),
    );
    expect(clearError).toHaveBeenCalled();
  });

  it("hides payment methods and submits no payments for a credit sale", async () => {
    submit.mockResolvedValue({ doctype: "Sales Invoice", name: "SINV-0004" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent(
      screen.getByLabelText("Enable credit sale"),
      "valueChange",
      true,
    );
    expect(screen.getByText("Payment methods")).toBeTruthy();
    expect(screen.getByLabelText("Cash amount").props.editable).toBe(false);
    expect(screen.getByLabelText("Allocate all to Cash").props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "100");
    await fireEvent.press(screen.getByLabelText("Allocate all to Cash"));
    expect(screen.getByLabelText("Cash amount").props.value).toBe("");

    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          isCreditSale: true,
          payments: [],
        }),
      ),
    );
  });

  it.each([false, true])("uses the credit-sale default with lock=%s", async (locked) => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ default: true, mode_of_payment: "Cash" }],
        pos_profile: {
          allow_credit_sales: true,
          default_sale_type: "Credit Sale",
          lock_sale_type: locked,
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Enable credit sale").props.value).toBe(
        true,
      ),
    );
    expect(screen.getByLabelText("Choose credit sale due date")).toBeTruthy();
    expect(Boolean(screen.getByLabelText("Enable credit sale").props.disabled)).toBe(locked);
    if (locked) {
      fireEvent(screen.getByLabelText("Enable credit sale"), "valueChange", false);
      expect(screen.getByLabelText("Enable credit sale").props.value).toBe(true);
    }
  });

  it("uses a native date picker and prevents credit due dates before the posting date", async () => {
    mockUsePosCheckoutPreview.mockReturnValue({
      data: {
        items: [],
        posting_date: "2026-09-10",
        totals: { grand_total: 116, net_total: 100 },
      },
      error: null,
      isLoading: false,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent(
      screen.getByLabelText("Enable credit sale"),
      "valueChange",
      true,
    );
    await fireEvent.press(screen.getByLabelText("Choose credit sale due date"));

    const picker = screen.getByLabelText("Credit sale date picker");
    expect(picker.props.minimumDate).toEqual(new Date(2026, 8, 10, 12));

    await fireEvent(picker, "valueChange", {}, new Date(2026, 8, 9, 12));
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    expect(submit).not.toHaveBeenCalled();
    expect(screen.getByText("Choose the posting date or a later date.")).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByLabelText("Choose credit sale due date").props.style).borderColor).toBe(lightPalette.error);
    await fireEvent.press(screen.getByLabelText("Choose credit sale due date"));
    const correctedPicker = screen.getByLabelText("Credit sale date picker");
    await fireEvent(correctedPicker, "valueChange", {}, new Date(2026, 8, 12, 12));
    expect(screen.queryByText("Choose the posting date or a later date.")).toBeNull();
    expect(screen.getByText("Sep 12, 2026")).toBeTruthy();
  });

  it("renders the authoritative item, tax, total, and payment review summary", async () => {
    mockUsePosCheckoutPreview.mockReturnValue({
      data: {
        items: [
          {
            amount: 100,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            row_name: "item-row",
            uom: "Nos",
          },
        ],
        taxes: [
          {
            description: "VAT",
            included_in_print_rate: false,
            rate: 16,
            tax_amount: 16,
          },
        ],
        totals: {
          grand_total: 116,
          net_total: 100,
          rounded_total: 116,
          total_taxes_and_charges: 16,
        },
      },
      error: null,
      isLoading: false,
      revalidate: jest.fn().mockResolvedValue({ items: [], totals: { grand_total: 116, net_total: 100 } }), previewLoyalty: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    expect(screen.getByText("Invoice summary")).toBeTruthy();
    expect(screen.queryByText("1 × Stock item")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Invoice summary"));
    expect(
      within(screen.getByTestId("checkout-summary")).queryByText("ABC Corps"),
    ).toBeNull();
    const renderedCheckout = JSON.stringify(screen.toJSON());
    expect(
      renderedCheckout.indexOf("checkout-payment-methods"),
    ).toBeLessThan(renderedCheckout.indexOf("checkout-summary"));
    expect(screen.getByText("1 × Stock item")).toBeTruthy();
    expect(screen.getByText("Subtotal")).toBeTruthy();
    expect(screen.getByText("VAT · 16%")).toBeTruthy();
    expect(screen.getByText("Grand total")).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Balance")).toBeTruthy());
  });

  it("updates the review summary with cash change or an outstanding balance", async () => {
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Cash amount").props.value).toBe("116.00"),
    );
    await fireEvent.press(screen.getByLabelText("Invoice summary"));
    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "120");
    expect(screen.getByText("Cash change")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "100");
    expect(screen.getByText("Outstanding")).toBeTruthy();
  });

  it("submits a split allocation across configured manual payment modes", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
          { mode_of_payment: "M-Pesa", type: "Phone" },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    submit.mockResolvedValue({ doctype: "Sales Invoice", name: "SINV-0003" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "16");
    await fireEvent.changeText(screen.getByLabelText("M-Pesa amount"), "100");
    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          payments: [
            { amount: 16, mode_of_payment: "Cash" },
            { amount: 100, mode_of_payment: "M-Pesa" },
          ],
        }),
      ),
    );
  });

  it("requires and submits a transaction reference for a configured bank payment mode", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
          { mode_of_payment: "Bank transfer", type: "Bank" },
        ],
        pos_profile: {
          modes_of_payment: [
            {
              mode_of_payment: "Bank transfer",
              requires_reference: true,
              type: "Bank",
            },
          ],
          name: "POS-001",
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    submit.mockResolvedValue({ doctype: "Sales Invoice", name: "SINV-0005" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "");
    await fireEvent.changeText(
      screen.getByLabelText("Bank transfer amount"),
      "116",
    );

    expect(
      screen.getByLabelText("Bank transfer transaction reference"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "A transaction reference is required for Bank transfer.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Complete sale").props.accessibilityState.disabled,
    ).toBe(false);
    await fireEvent.press(screen.getByLabelText("Complete sale"));
    expect(submit).not.toHaveBeenCalled();
    const referenceInput = screen.getByLabelText("Bank transfer transaction reference");
    expect(StyleSheet.flatten(referenceInput.props.style).borderColor).toBe(lightPalette.error);
    expect(screen.getByText("Enter the transaction reference.")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText("Bank transfer transaction reference"),
      "RCP-001",
    );
    expect(screen.queryByText("Enter the transaction reference.")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Complete sale"));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          payments: [
            {
              amount: 116,
              mode_of_payment: "Bank transfer",
              reference_date: localDateString(),
              reference_no: "RCP-001",
            },
          ],
        }),
      ),
    );
  });

  it("resolves a missing customer phone before opening gateway payment", async () => {
    const resolveCustomerPhone = jest.fn().mockResolvedValue({
      customer: "CUST-001",
      mobile_no: "0712345678",
      source: "Contact",
    });
    const initiate = jest.fn().mockResolvedValue({
      amount: 116,
      mode_of_payment: "M-Pesa STK",
      name: "GPL-001",
      status: "Pending",
    });
    mockUseGatewayPayment.mockReturnValue({
      attachC2B: jest.fn(),
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus: jest.fn(),
      initiate,
      isWorking: false,
      resolveCustomerPhone,
      searchC2B: jest.fn(),
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
          {
            mode_of_payment: "M-Pesa STK",
            payment_gateway: "M-Pesa",
            type: "Phone",
          },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const materializeGatewayDraft = jest.fn().mockResolvedValue({
      doctype: "Sales Invoice",
      name: "SINV-DRAFT-001",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[]}
        onBack={jest.fn()}
        onComplete={onComplete}
        onMaterializeGatewayDraft={materializeGatewayDraft}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await waitFor(() =>
      expect(resolveCustomerPhone).toHaveBeenCalledWith({
        customer: "CUST-001",
        posProfile: "POS-001",
      }),
    );
    await fireEvent.press(screen.getByLabelText("Pay with M-Pesa STK"));
    await waitFor(() =>
      expect(
        screen.getByLabelText("Gateway customer phone number").props.value,
      ).toBe("0712345678"),
    );
    await fireEvent.press(screen.getByLabelText("Send STK payment request"));

    await waitFor(() =>
      expect(initiate).toHaveBeenCalledWith(
        expect.objectContaining({
          accountReference: "SINV-DRAFT-001",
          phoneNumber: "0712345678",
        }),
      ),
    );
    expect(materializeGatewayDraft).toHaveBeenCalledTimes(1);
  });

  it("explains when gateway phone resolution cannot find a number", async () => {
    const resolveCustomerPhone = jest.fn().mockResolvedValue({
      customer: "CUST-001",
      mobile_no: null,
      source: null,
    });
    mockUseGatewayPayment.mockReturnValue({
      attachC2B: jest.fn(),
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus: jest.fn(),
      initiate: jest.fn(),
      isWorking: false,
      resolveCustomerPhone,
      searchC2B: jest.fn(),
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          {
            mode_of_payment: "M-Pesa STK",
            payment_gateway: "M-Pesa",
            type: "Phone",
          },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await waitFor(() =>
      expect(resolveCustomerPhone).toHaveBeenCalledWith({
        customer: "CUST-001",
        posProfile: "POS-001",
      }),
    );
    await fireEvent.press(screen.getByLabelText("Pay with M-Pesa STK"));
    await waitFor(() =>
      expect(
        screen.getByText(
        "No phone number was found for this customer. Enter one manually.",
        ),
      ).toBeTruthy(),
    );
    expect(screen.getByLabelText("Gateway customer phone number").props.value).toBe("");
  });

  it("does not retain a resolved phone after the checkout customer changes", async () => {
    const resolveCustomerPhone = jest
      .fn()
      .mockImplementation(({ customer }: { customer: string }) =>
        Promise.resolve({
          customer,
          mobile_no: customer === "CUST-001" ? "0712345678" : "0798765432",
          source: "Customer",
        }),
      );
    mockUseGatewayPayment.mockReturnValue({
      attachC2B: jest.fn(),
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus: jest.fn(),
      initiate: jest.fn(),
      isWorking: false,
      resolveCustomerPhone,
      searchC2B: jest.fn(),
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          {
            mode_of_payment: "M-Pesa STK",
            payment_gateway: "M-Pesa",
            type: "Phone",
          },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await waitFor(() =>
      expect(resolveCustomerPhone).toHaveBeenCalledWith({
        customer: "CUST-001",
        posProfile: "POS-001",
      }),
    );
    await fireEvent.press(screen.getByLabelText("Pay with M-Pesa STK"));
    await waitFor(() =>
      expect(screen.getByLabelText("Gateway customer phone number").props.value).toBe(
        "0712345678",
      ),
    );

    await act(async () => {
      screen.rerender(
        <PosCheckoutScreen
          currency="KES"
          items={[]}
          onBack={jest.fn()}
          onComplete={onComplete}
          orderType="Invoice"
          saleCustomer={{ customer: "CUST-002", customerName: "Other Corp" }}
          subtotal={100}
        />,
      );
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(resolveCustomerPhone).toHaveBeenCalledWith({
        customer: "CUST-002",
        posProfile: "POS-001",
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Gateway customer phone number").props.value).toBe(
        "0798765432",
      ),
    );
  });

  it.each([[0, "same"], [16, "same"], [0, "changed"], [0, "failed"]] as const)("caps prompts and revalidates gateway pricing (cash split %i, %s)", async (cash, pricing) => {
    const revalidate = pricing === "failed"
      ? jest.fn().mockRejectedValue(new Error("Could not confirm payment"))
      : jest.fn().mockResolvedValue({ items: [], totals: { grand_total: pricing === "changed" ? 120 : 116 } });
    mockUsePosCheckoutPreview.mockReturnValue({
      data: { items: [], totals: { grand_total: 116, net_total: 100 } },
      error: null, isLoading: false, previewLoyalty: jest.fn(), revalidate,
    });
    const initiate = jest.fn().mockResolvedValue({
      amount: 116 - cash,
      mode_of_payment: "M-Pesa STK",
      name: "GPL-001",
      status: "Pending",
    });
    const getStatus = jest.fn().mockResolvedValue({
      amount: 116 - cash,
      mode_of_payment: "M-Pesa STK",
      name: "GPL-001",
      status: "Paid",
    });
    mockUseGatewayPayment.mockReturnValue({
      attachC2B: jest.fn(),
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus,
      initiate,
      isWorking: false,
      resolveCustomerPhone: jest.fn(),
      searchC2B: jest.fn(),
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
          {
            mode_of_payment: "M-Pesa STK",
            payment_gateway: "M-Pesa",
            type: "Phone",
          },
        ],
        pos_profile: { name: "POS-001", allow_credit_sales: true },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{
          customer: "CUST-001",
          customerName: "ABC Corps",
          mobile: "0712345678",
        }}
        subtotal={100}
      />,
    );

    if (cash) await fireEvent.changeText(screen.getByLabelText("Cash amount"),String(cash));
    await fireEvent.press(screen.getByLabelText("Pay with M-Pesa STK"));
    expect(Number(screen.getByLabelText("Gateway payment amount").props.value)).toBe(116-cash);
    for (const invalid of ["0","1.234",String(117-cash)]) {
      await fireEvent.changeText(screen.getByLabelText("Gateway payment amount"),invalid);
      await fireEvent.press(screen.getByLabelText("Send STK payment request"));
      expect(initiate).not.toHaveBeenCalled();
    }
    await fireEvent.changeText(screen.getByLabelText("Gateway payment amount"),String(116-cash));
    await fireEvent.press(screen.getByLabelText("Send STK payment request"));

    await waitFor(() => expect(revalidate).toHaveBeenCalledTimes(1));
    if (pricing !== "same") {
      await waitFor(() => expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining(
        pricing === "changed" ? "total has changed" : "Could not confirm payment",
      )));
      expect(initiate).not.toHaveBeenCalled();
      expect(submit).not.toHaveBeenCalled();
      return;
    }

    await waitFor(() =>
      expect(initiate).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 116-cash,
          customer: "CUST-001",
          modeOfPayment: "M-Pesa STK",
          phoneNumber: "0712345678",
          posProfile: "POS-001",
        }),
      ),
    );
    expect(screen.getByLabelText("Back to cart").props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText("Enable credit sale").props.disabled).toBe(true);
    await fireEvent(screen.getByLabelText("Enable credit sale"), "valueChange", true);
    expect(screen.getByLabelText("Enable credit sale").props.value).toBe(false);
    expect(
      screen.getByText(
        "Verify the selected gateway payment to continue. Checkout unlocks after confirmation.",
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Send STK payment request")).toBeNull();
    expect(screen.queryByLabelText("Gateway customer phone number")).toBeNull();
    expect(screen.queryByLabelText("Gateway payment amount")).toBeNull();
    expect(screen.queryByLabelText("Find C2B payment")).toBeNull();
    expect(screen.getByText("Awaiting payment")).toBeTruthy();
    expect(screen.getByLabelText("Close gateway payment").props.accessibilityState.disabled).toBe(true);
    expect(
      screen.getByLabelText("Complete sale").props.accessibilityState.disabled,
    ).toBe(true);

    await fireEvent.press(
      screen.getByLabelText("Check gateway payment status"),
    );
    await waitFor(() => expect(getStatus).toHaveBeenCalledWith("GPL-001"));
    await waitFor(() =>
      expect(screen.queryByLabelText("Close gateway payment")).toBeNull(),
    );
    expect(
      screen.getByLabelText("Complete sale").props.accessibilityState.disabled,
    ).toBe(false);
    expect(submit).toHaveBeenCalledTimes(cash ? 0 : 1);
  });

  it("allows editing and retrying an STK request after it expires", async () => {
    const initiate = jest
      .fn()
      .mockResolvedValue({
        amount: 116,
        mode_of_payment: "M-Pesa STK",
        name: "GPL-001",
        status: "Pending",
      });
    const getStatus = jest.fn().mockResolvedValue({
      amount: 116,
      mode_of_payment: "M-Pesa STK",
      name: "GPL-001",
      status: "Expired",
    });
    mockUseGatewayPayment.mockReturnValue({
      attachC2B: jest.fn(),
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus,
      initiate,
      isWorking: false,
      resolveCustomerPhone: jest.fn(),
      searchC2B: jest.fn(),
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          {
            mode_of_payment: "M-Pesa STK",
            payment_gateway: "M-Pesa",
            type: "Phone",
          },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{
          customer: "CUST-001",
          customerName: "ABC Corps",
          mobile: "0712345678",
        }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Pay with M-Pesa STK"));
    await fireEvent.press(screen.getByLabelText("Send STK payment request"));
    await waitFor(() => expect(initiate).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("Gateway customer phone number")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Check gateway payment status"));
    await waitFor(() => expect(getStatus).toHaveBeenCalledWith("GPL-001"));
    expect(screen.getByText("Send payment request")).toBeTruthy();
    expect(
      screen.getByLabelText("Gateway customer phone number").props.editable,
    ).toBe(true);

    await fireEvent.changeText(
      screen.getByLabelText("Gateway customer phone number"),
      "0798765432",
    );
    await fireEvent.press(screen.getByLabelText("Send STK payment request"));
    await waitFor(() => expect(initiate).toHaveBeenCalledTimes(2));
    expect(initiate.mock.calls[1][0]).toEqual(
      expect.objectContaining({ phoneNumber: "0798765432" }),
    );
    expect(initiate.mock.calls[1][0].idempotencyKey).not.toBe(initiate.mock.calls[0][0].idempotencyKey);
  });

  it.each(["Paid","Authorized"])("handles repeated realtime %s notifications without a duplicate checkout", async status => {
    const initiate = jest.fn().mockResolvedValue({
      amount: 116,
      mode_of_payment: "M-Pesa STK",
      name: "GPL-001",
      status: "Pending",
    });
    let onGatewayChange:
      | ((payment: {
          amount: number;
          mode_of_payment: string;
          name: string;
          status: string;
        }) => void)
      | undefined;
    mockUseGatewayPayment.mockReturnValue({
      attachC2B: jest.fn(),
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus: jest.fn(),
      initiate,
      isWorking: false,
      resolveCustomerPhone: jest.fn(),
      searchC2B: jest.fn(),
    });
    mockUseGatewayPaymentRealtime.mockImplementation((onChange) => {
      onGatewayChange = onChange;
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
          {
            mode_of_payment: "M-Pesa STK",
            payment_gateway: "M-Pesa",
            type: "Phone",
          },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{
          customer: "CUST-001",
          customerName: "ABC Corps",
          mobile: "0712345678",
        }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Pay with M-Pesa STK"));
    await fireEvent.press(screen.getByLabelText("Send STK payment request"));
    await waitFor(() =>
      expect(
        screen.getByLabelText("Complete sale").props.accessibilityState
          .disabled,
      ).toBe(true),
    );

    for (let notification=0; notification<2; notification++) await act(async () => {
      onGatewayChange?.({
        amount: 116,
        mode_of_payment: "M-Pesa STK",
        name: "GPL-001",
        status,
      });
    });

    expect(submit).toHaveBeenCalledTimes(status === "Paid" ? 1 : 0);
    await waitFor(() =>
      expect(screen.queryByLabelText("Close gateway payment")).toBeNull(),
    );
    expect(
      screen.getByLabelText("Complete sale").props.accessibilityState.disabled,
    ).toBe(false);
  });

  it.each([0, 16])("attaches matching C2B payments and preserves cash splits (%i)", async cash => {
    const attachC2B = jest.fn().mockResolvedValue({
      amount: 116 - cash,
      mode_of_payment: "M-Pesa STK",
      name: "GPL-C2B-001",
      status: "Paid",
    });
    const searchC2B = jest.fn().mockResolvedValue([
      {
        amount: 116 - cash,
        currency: "KES",
        name: "C2B-001",
        party_name: "ABC Corps",
        transaction_id: "TXN-001",
      },
    ]);
    mockUseGatewayPayment.mockReturnValue({
      attachC2B,
      cancel: jest.fn(),
      clearError: jest.fn(),
      error: null,
      getStatus: jest.fn(),
      initiate: jest.fn(),
      isWorking: false,
      resolveCustomerPhone: jest.fn(),
      searchC2B,
    });
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
          {
            mode_of_payment: "M-Pesa STK",
            payment_gateway: "M-Pesa",
            type: "Phone",
          },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    if (cash) await fireEvent.changeText(screen.getByLabelText("Cash amount"), String(cash));
    await fireEvent.press(screen.getByLabelText("Pay with M-Pesa STK"));
    await fireEvent.press(screen.getByLabelText("Find C2B payment"));
    expect(Number(screen.getByLabelText("Gateway payment amount").props.value)).toBe(116 - cash);
    await fireEvent.changeText(
      screen.getByLabelText("Search C2B payments"),
      "TXN-001",
    );
    await fireEvent.press(
      screen.getByLabelText("Search incoming C2B payments"),
    );

    await waitFor(() =>
      expect(searchC2B).toHaveBeenCalledWith({
        currency: "KES",
        customer: "CUST-001",
        modeOfPayment: "M-Pesa STK",
        posProfile: "POS-001",
        query: "TXN-001",
      }),
    );
    await fireEvent.press(screen.getByLabelText("Attach C2B payment TXN-001"));
    await waitFor(() =>
      expect(attachC2B).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 116 - cash,
          customer: "CUST-001",
          modeOfPayment: "M-Pesa STK",
          posProfile: "POS-001",
          transactionReference: "TXN-001",
        }),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByLabelText("Complete sale").props.accessibilityState
          .disabled,
      ).toBe(false),
    );
    expect(submit).toHaveBeenCalledTimes(cash ? 0 : 1);
  });

  it("disables completion when an electronic payment exceeds the invoice total", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
          { mode_of_payment: "M-Pesa", type: "Phone" },
        ],
        pos_profile: { name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Invoice"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Cash amount").props.value).toBe("116.00"),
    );
    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "");
    await fireEvent.changeText(screen.getByLabelText("M-Pesa amount"), "117");

    await waitFor(() =>
      expect(
        screen.getByText("Only cash can exceed the total and return change."),
      ).toBeTruthy(),
    );
    expect(
      screen.getByLabelText("Complete sale").props.accessibilityState.disabled,
    ).toBe(true);
  });

  it("selects and submits a Sales Order delivery date", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-09-01T12:00:00"));
    try {
      submit.mockResolvedValue({
        doctype: "Sales Order",
        name: "SAL-ORD-0001",
      });
      const screen = await render(
        <PosCheckoutScreen
          currency="KES"
          items={[
            {
              allow_negative_stock: false,
              available_qty: 4,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: 1,
              rate: 100,
              uom: "Nos",
            },
          ]}
          onBack={jest.fn()}
          onComplete={onComplete}
          orderType="Order"
          saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
          subtotal={100}
        />,
      );

      const deliveryLabel = screen.getByText("Enter delivery date");
      const deliveryPicker = screen.getByLabelText(
        "Choose Sales Order delivery date",
      );
      expect(deliveryLabel.parent).toBe(deliveryPicker.parent);
      expect(StyleSheet.flatten(deliveryLabel.parent?.props.style)).toMatchObject({
        borderWidth: 1,
        padding: 16,
      });
      expect(StyleSheet.flatten(deliveryPicker.props.style)).toMatchObject({
        minHeight: 56,
      });
      expect(
        screen.queryByText("Choose when this order should be delivered."),
      ).toBeNull();
      expect(
        screen.queryByText(
          "This POS profile does not allow an advance payment for Sales Orders.",
        ),
      ).toBeNull();
      await fireEvent.press(deliveryPicker);
      await fireEvent(
        screen.getByTestId("sales-order-delivery-date-picker"),
        "valueChange",
        {},
        new Date(2026, 8, 12, 12),
      );

      await fireEvent.press(screen.getByLabelText("Complete Order"));
      expect(screen.queryByText(/Confirm submission of sales order/)).toBeNull();

      await waitFor(() =>
        expect(submit).toHaveBeenCalledWith(
          expect.objectContaining({
            deliveryDate: "2026-09-12",
            orderType: "Order",
            payments: [],
          }),
        ),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("presents an edited workflow order as a save without an initial workflow action", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [{ default: true, mode_of_payment: "Cash" }],
        pos_profile: {
          name: "POS-001",
          workflow: {
            enabled: true,
            workflows: {
              "Sales Order": {
                name: "Sales Order Approval",
                state_field: "workflow_state",
                transitions: [{
                  action: "Send for Payment Confirmation",
                  next_state: "Pending Payment Confirmation",
                  state: "Draft",
                }],
              },
            },
          },
        },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    submit.mockResolvedValue({
      docstatus: 0,
      doctype: "Sales Order",
      name: "SAL-ORD-00141",
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[{
          allow_negative_stock: false,
          available_qty: 4,
          is_stock_item: true,
          item_code: "ITEM-001",
          item_name: "Stock item",
          qty: 3,
          rate: 100,
          uom: "Nos",
        }]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        sourceInvoice={{ doctype: "Sales Order", name: "SAL-ORD-00141" }}
        subtotal={300}
      />,
    );

    expect(screen.getByLabelText("Save order changes")).toBeTruthy();
    expect(screen.queryByText("Next action: Send for Payment Confirmation")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Save order changes"));
    await waitFor(() => expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceInvoice: { doctype: "Sales Order", name: "SAL-ORD-00141" },
        workflowAction: undefined,
      }),
    ));
  });

  it("uses the cashier's local calendar date for the default delivery date", async () => {
    jest.useFakeTimers();
    // Construct the instant in the test runner's local timezone. The picker
    // must use the cashier's local calendar date rather than an ISO/UTC date.
    jest.setSystemTime(new Date(2026, 8, 27, 0, 30));
    try {
      const screen = await render(
        <PosCheckoutScreen
          currency="KES"
          items={[
            {
              allow_negative_stock: false,
              available_qty: 4,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: 1,
              rate: 100,
              uom: "Nos",
            },
          ]}
          onBack={jest.fn()}
          onComplete={onComplete}
          orderType="Order"
          saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
          subtotal={100}
        />,
      );

      expect(screen.getByText("Sep 27, 2026")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it("completes a Sales Order without a confirmation or success popup", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-09-01T12:00:00"));
    try {
      submit.mockResolvedValue({
        doctype: "Sales Order",
        name: "SAL-ORD-0003",
      });
      const screen = await render(
        <PosCheckoutScreen
          currency="KES"
          items={[
            {
              allow_negative_stock: false,
              available_qty: 4,
              is_stock_item: true,
              item_code: "ITEM-001",
              item_name: "Stock item",
              qty: 1,
              rate: 100,
              uom: "Nos",
            },
          ]}
          onBack={jest.fn()}
          onComplete={onComplete}
          orderType="Order"
          saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
          subtotal={100}
        />,
      );

      await fireEvent.press(
        screen.getByLabelText("Choose Sales Order delivery date"),
      );
      await fireEvent(
        screen.getByTestId("sales-order-delivery-date-picker"),
        "valueChange",
        {},
        new Date(2026, 8, 12, 12),
      );
      await fireEvent.press(screen.getByLabelText("Complete Order"));
      await waitFor(() =>
        expect(onComplete).toHaveBeenCalledWith({
          doctype: "Sales Order",
          name: "SAL-ORD-0003",
        }),
      );
      expect(screen.queryByText("Sales order SAL-ORD-0003 submitted.")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("collects an optional Sales Order advance only when the POS profile permits it", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
        ],
        pos_profile: { allow_sales_order_payments: true, name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    submit.mockResolvedValue({ doctype: "Sales Order", name: "SAL-ORD-0002" });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Invoice summary"));
    expect(screen.getByText("1 × Stock item")).toBeTruthy();
    expect(screen.getByText("Estimated total")).toBeTruthy();
    expect(
      screen.getByText(
        "Final taxes and totals will be confirmed when the Sales Order is submitted.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Sales Order advance payment")).toBeTruthy();
    const cashAmount = screen.getByLabelText("Cash amount");
    const cashButton = screen.getByLabelText("Allocate all to Cash");
    const paymentRow = cashAmount.parent?.parent;
    expect(paymentRow?.children[0]).toBe(cashAmount.parent);
    expect(paymentRow?.children[1]).toBe(cashButton);
    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "40");
    expect(screen.getByText("Advance payment")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Complete Order"));
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          orderType: "Order",
          payments: [{ amount: 40, mode_of_payment: "Cash" }],
        }),
      ),
    );
  });

  it("blocks a Sales Order advance above the order total", async () => {
    mockUsePosBootstrap.mockReturnValue({
      data: {
        payment_modes: [
          { default: true, mode_of_payment: "Cash", type: "Cash" },
        ],
        pos_profile: { allow_sales_order_payments: true, name: "POS-001" },
      },
      error: null,
      isLoading: false,
      reload: jest.fn(),
    });
    const screen = await render(
      <PosCheckoutScreen
        currency="KES"
        items={[
          {
            allow_negative_stock: false,
            available_qty: 4,
            is_stock_item: true,
            item_code: "ITEM-001",
            item_name: "Stock item",
            qty: 1,
            rate: 100,
            uom: "Nos",
          },
        ]}
        onBack={jest.fn()}
        onComplete={onComplete}
        orderType="Order"
        saleCustomer={{ customer: "CUST-001", customerName: "ABC Corps" }}
        subtotal={100}
      />,
    );

    await fireEvent.changeText(screen.getByLabelText("Cash amount"), "101");

    expect(
      screen.getByText("An advance cannot exceed the Sales Order total."),
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Complete Order").props.accessibilityState
        .disabled,
    ).toBe(true);
  });
});
