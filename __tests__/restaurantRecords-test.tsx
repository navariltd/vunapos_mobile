import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import RestaurantRecords from "@/app/(restaurant)/more/[page]";
import { createDraftStore } from "@/features/restaurant/state/draftStore";
import { newOrderDraft } from "@/features/restaurant/logic/orderDraft";

let mockParams: Record<string, string> = {};
const mockToast = { error: jest.fn() };
const mockContext = { kitchenOnly: false, canTakePayment: true, shiftReady: true,
  posProfile: "Cafe", currency: "KES", currencyPrecision: 2, paymentModes: [], cartStore: createDraftStore(),
  settings: { service_types: [{ name: "Takeaway", is_default: true }] },
  profile: { allow_customer_management: true, allow_customer_payments: true,
    navigation_access: { customers: true, sales: true, receive: true, history: true, reconcile: true } } };
jest.mock("expo-router", () => ({ useLocalSearchParams: () => mockParams, Redirect: () => null,
  Stack: { Screen: () => null }, router: { push: jest.fn(), navigate: jest.fn(), canGoBack: () => true, back: jest.fn() } }));
jest.mock("@/components/feedback/ToastProvider", () => ({ useToast: () => mockToast }));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({ useRestaurant: () => mockContext }));
jest.mock("@/features/pos/screens/PosCustomersScreen", () => ({ PosCustomersScreen: () => null }));
jest.mock("@/features/pos/screens/PosInvoicesScreen", () => ({ PosInvoicesScreen: () => null }));
jest.mock("@/features/pos/screens/PosInvoiceDetailsScreen", () => ({ PosInvoiceDetailsScreen: () => null }));
jest.mock("@/features/pos/screens/PosCustomerDetailsScreen", () => ({ PosCustomerDetailsScreen: (props: any) => {
  const { Button } = require("react-native");
  const customer = { customer: "CUST", customerName: "Customer" };
  return <>{props.onStartSale && <Button title="New sale" onPress={() => props.onStartSale(customer)} />}
    {props.onReceivePayment && <Button title="Receive" onPress={() => props.onReceivePayment(customer)} />}</>;
} }));
jest.mock("@/features/pos/screens/PosPaymentsScreen", () => ({ PosPaymentsScreen: (props: any) => {
  const { Text } = require("react-native");
  return <Text>{`${props.initialReceiveCustomer?.customer}|${props.initialReceiveInvoice}`}</Text>;
} }));
beforeEach(() => { jest.clearAllMocks(); mockParams = { page: "customer", name: "CUST" };
  mockContext.cartStore.reset(); mockContext.canTakePayment = true; });
it("opens the existing receive workflow with the selected customer", async () => {
  await render(<RestaurantRecords />);
  await fireEvent.press(screen.getByText("Receive"));
  expect(router.push).toHaveBeenCalledWith(expect.objectContaining({ params: { page: "payments", receiveCustomer: "CUST", receiveCustomerName: "Customer" } }));
});
it("prefills an invoice payment and does not expose receipt collection to waiters", async () => {
  mockParams = { page: "payments", receiveCustomer: "CUST", receiveInvoice: "INV" };
  const view = await render(<RestaurantRecords />);
  expect(screen.getByText("CUST|INV")).toBeTruthy();
  mockContext.canTakePayment = false;
  mockParams = { page: "customer", name: "CUST" };
  await view.rerender(<RestaurantRecords />);
  expect(screen.queryByText("Receive")).toBeNull();
});
it("starts an independent restaurant draft but protects unfinished work", async () => {
  await render(<RestaurantRecords />);
  await fireEvent.press(screen.getByText("New sale"));
  expect(mockContext.cartStore.getState().draft?.header.customer).toBe("CUST");
  expect(router.navigate).toHaveBeenCalled();
  jest.mocked(router.navigate).mockClear();
  const protectedDraft = { ...newOrderDraft({ pos_profile: "Cafe", service_type: "Takeaway", idempotency_key: "pending" }), placement: {} };
  mockContext.cartStore.setDraft(protectedDraft);
  await fireEvent.press(screen.getByText("New sale"));
  expect(mockContext.cartStore.getState().draft).toBe(protectedDraft);
  expect(router.navigate).not.toHaveBeenCalled();
  expect(mockToast.error).toHaveBeenCalledWith(expect.stringMatching(/recover/));
});
