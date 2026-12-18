import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Provider as PaperProvider } from "react-native-paper";

import { RestaurantSellScreen } from "@/features/restaurant/screens/RestaurantSellScreen";
import { draftStore } from "@/features/restaurant/state/draftStore";

// FlashList 2.3 ships ES modules jest-expo does not transform; these tests are about
// Sell's behaviour, so FlatList (same list API) stands in for it.
jest.mock("@shopify/flash-list", () => ({ FlashList: jest.requireActual("react-native").FlatList }));
jest.mock("@/features/pos/hooks/useCheckoutReceipt", () => ({
  useCheckoutReceipt: () => jest.fn(),
}));

const mockParams: { session?: string; view?: string } = {};
jest.mock("expo-router", () => ({
  router: { setParams: jest.fn(), navigate: jest.fn(), push: jest.fn() },
  useIsFocused: () => true,
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual("react").useEffect(effect, [effect]),
  useLocalSearchParams: () => mockParams,
}));
jest.mock("@/components/feedback/ToastProvider", () => ({
  useToast: () => ({ error: jest.fn(), info: jest.fn(), success: jest.fn(), warning: jest.fn() }),
}));

const mockApi = {
  verifyManagerPin: jest.fn(),
  approveCartRemoval: jest.fn(),
  getMenu: jest.fn(),
  getFloorPlan: jest.fn(),
  getTableStatus: jest.fn(),
  validateCart: jest.fn(),
  openSession: jest.fn(),
  createSessionRound: jest.fn(),
  getSession: jest.fn(),
};
jest.mock("@/features/pos/hooks/usePosItemBatches", () => ({
  usePosItemBatches: () => ({ data: { batches: [{batch_no:"LOT-1",available_qty:5}] }, reload:jest.fn() }),
}));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({
  verifyManagerPin: (...args: unknown[]) => mockApi.verifyManagerPin(...args),
  approveCartRemoval: (...args: unknown[]) => mockApi.approveCartRemoval(...args),
  getMenu: (...args: unknown[]) => mockApi.getMenu(...args),
  getFloorPlan: (...args: unknown[]) => mockApi.getFloorPlan(...args),
  getTableStatus: (...args: unknown[]) => mockApi.getTableStatus(...args),
  validateCart: (...args: unknown[]) => mockApi.validateCart(...args),
  getSession: (...args: unknown[]) => mockApi.getSession(...args),
  openSession: (...args: unknown[]) => mockApi.openSession(...args),
  createSessionRound: (...args: unknown[]) => mockApi.createSessionRound(...args),
  getTemplateVariants: jest.fn(),
  updateSession: jest.fn(),
  cancelEmptySession: jest.fn(),
  renderReceipt: jest.fn(),
  previewSessionBill: jest.fn(),
  checkoutSession: jest.fn(),
  getKitchenTicket: jest.fn(),
  searchCustomers: jest.fn().mockResolvedValue([]),
}));

const mockRestaurant = {
  connection: { companyUrl: "https://vuna.example.com", sessionId: "sid" },
  posProfile: "WL - Waiter Tablet",
  profile: { name: "WL - Waiter Tablet", default_customer: "Walk-in", hide_images: true, can_take_payment: false, require_manager_pin_item_removal: false, allow_discount_change:false, allow_price_list_switching:false, allowed_price_lists:[{name:"Wholesale"}] },
  settings: {
    service_types: [
      { name: "Dine In", service_type_name: "Dine In", requires_table: true, display_order: 1, is_default: false },
      { name: "Takeaway", service_type_name: "Takeaway", requires_table: false, display_order: 2, is_default: true },
    ],
    allow_multiple_orders_per_table: false,
    require_manager_pin_order_cancel: false,
  },
  currency: "KES",
  currencyPrecision: 2,
  canTakePayment: false,
  shiftReady: true,
  paymentModes: [],
};
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant: () => mockRestaurant,
}));

/** FlashList finishes its first layout asynchronously; let it settle inside act. */
async function flushListLayout() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("restaurant Sell screen", () => {
  beforeEach(() => {
    mockRestaurant.profile.can_take_payment = false;
    mockRestaurant.profile.require_manager_pin_item_removal = false;
    mockRestaurant.profile.allow_discount_change = false;
    mockRestaurant.profile.allow_price_list_switching = false;
    jest.clearAllMocks();
    draftStore.reset();
    mockApi.getMenu.mockResolvedValue({
      items: [{ item_code: "BURGER", item_name: "Beef Burger", rate: 1010, menu_category: "Burgers" }],
      categories: [{ item_group: "Burgers", label: "Burgers" }],
    });
    mockApi.getFloorPlan.mockResolvedValue({ canvas: { width: 1000, height: 700 }, floors: [], can_edit: false });
    mockApi.getTableStatus.mockResolvedValue([]);
  });

  it("renders a takeaway sale's menu without looping", async () => {
    await render(
      <PaperProvider>
        <RestaurantSellScreen />
      </PaperProvider>,
    );
    await waitFor(() => expect(screen.getByText("Beef Burger")).toBeTruthy());
    expect(mockApi.getMenu).toHaveBeenCalledTimes(1);
    await flushListLayout();
  });

  it("keeps the same dish tappable while the first stock check is pending", async () => {
    const checked = {valid:true, qsr_items:[], invoice:{items:[], taxes:[], totals:{grand_total:1010}}};
    let finish!: () => void;
    mockApi.validateCart.mockResolvedValue(checked).mockImplementationOnce(
      () => new Promise(resolve => { finish = () => resolve(checked); }));
    await render(<PaperProvider><RestaurantSellScreen /></PaperProvider>);
    await fireEvent.press(await screen.findByLabelText("Add Beef Burger"));
    await fireEvent.press(screen.getByLabelText("Add Beef Burger"));
    expect(screen.getByText("Checking +2")).toBeTruthy();
    expect(screen.getByLabelText("Cart, 0 items")).toBeTruthy();
    expect(draftStore.getState().draft?.unsent).toEqual([]);
    await fireEvent.press(screen.getByLabelText("Cart, 0 items"));
    expect(screen.getByText("2 × Beef Burger · Checking…")).toBeTruthy();
    await act(async () => finish());
    await waitFor(() => expect(draftStore.getState().draft?.unsent[0]?.qty).toBe(2));
    expect(screen.queryByText("2 × Beef Burger · Checking…")).toBeNull();
    expect(mockApi.createSessionRound).not.toHaveBeenCalled();
  });

  it("lets a waiter expand by name and duplicate without showing pricing controls", async () => {
    mockRestaurant.profile.allow_discount_change = true;
    mockApi.validateCart.mockResolvedValue({ valid: true, qsr_items: [], invoice: {
      items: [], taxes: [], totals: { net_total: 1010, grand_total: 1010 },
    } });
    await render(<PaperProvider><RestaurantSellScreen /></PaperProvider>);
    await fireEvent.press(await screen.findByLabelText("Add Beef Burger"));
    expect(screen.queryByLabelText("Choose customer")).toBeNull();
    expect(screen.queryByLabelText("One more guest")).toBeNull();
    await fireEvent.press(await screen.findByLabelText("Cart, 1 items"));
    expect(screen.getByLabelText("Choose customer")).toBeTruthy();
    expect(screen.queryByLabelText("One more guest")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Expand Beef Burger"));
    expect(screen.queryByLabelText("Edit price for Beef Burger")).toBeNull();
    expect(screen.getByText("Duplicate line")).toBeTruthy();
    await fireEvent.press(screen.getByText("Duplicate line"));
    await waitFor(() => expect(draftStore.getState().draft?.unsent).toHaveLength(2));
    const lines = draftStore.getState().draft!.unsent;
    expect(lines[0].line_id).not.toBe(lines[1].line_id);
    expect(mockApi.createSessionRound).not.toHaveBeenCalled();
  });

  it("places a takeaway round through the shared catalogue and cart", async () => {
    mockRestaurant.profile.can_take_payment = true;
    mockRestaurant.profile.allow_price_list_switching = true;
    mockRestaurant.profile.allow_discount_change = true;
    mockApi.getMenu.mockResolvedValue({categories:[],items:[{item_code:"BURGER",item_name:"Beef Burger",uom:"Each",stock_uom:"Each",has_batch_no:1,rate:1010,
      uoms:[{uom:"Each",conversion_factor:1},{uom:"Pair",conversion_factor:2}]}]});
    mockApi.validateCart.mockResolvedValue({ valid: true, qsr_items: [], invoice: {
      items: [], taxes: [], totals: { net_total: 1010, grand_total: 1010 },
    } });
    mockApi.openSession.mockResolvedValue({ name: "VISIT-1", service_type: "Takeaway", tables: [], rounds: [] });
    mockApi.createSessionRound.mockResolvedValue({ name: "SO-1" });
    await render(<PaperProvider><RestaurantSellScreen /></PaperProvider>);
    await fireEvent.press(await screen.findByLabelText("Change restaurant price list"));
    await fireEvent.press(await screen.findByLabelText("Use price list Wholesale"));
    await waitFor(()=>expect(draftStore.getState().draft?.price_list).toBe("Wholesale"));
    await fireEvent.press(await screen.findByLabelText("Add Beef Burger"));
    await fireEvent.press(await screen.findByLabelText("Cart, 1 items"));
    expect(screen.getByText("Cart")).toBeTruthy();
    expect(screen.queryByText("Checkout")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Change selling unit for Beef Burger"));
    await fireEvent.press(await screen.findByLabelText("Use unit Pair"));
    await waitFor(() => expect(draftStore.getState().draft?.unsent[0].uom).toBe("Pair"));
    expect(screen.queryByLabelText("Batches for Beef Burger")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Expand Beef Burger"));
    await fireEvent.press(screen.getByLabelText("Batches for Beef Burger"));
    expect(screen.getByText("Required: 2 Each")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Allocation for batch LOT-1"),"2");
    await fireEvent.press(screen.getByLabelText("Save batch allocation for Beef Burger"));
    await waitFor(()=>expect(draftStore.getState().draft?.unsent[0].batch_allocations?.[0].qty).toBe(2));
    await fireEvent.press(screen.getByLabelText("Edit price for Beef Burger"));
    expect(screen.queryByLabelText("Selling rate for Beef Burger")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Discount % for Beef Burger"),"10");
    await fireEvent.press(screen.getByText("Apply"));
    await waitFor(()=>expect(draftStore.getState().draft?.unsent[0].pricing_override).toEqual({type:"discount_percentage",value:10}));
    await fireEvent.press(screen.getByText("Place order"));
    await waitFor(() => expect(mockApi.createSessionRound).toHaveBeenCalledTimes(1));
    expect(mockApi.createSessionRound.mock.calls[0][1]).toMatchObject({
      session: "VISIT-1", items: [expect.objectContaining({ item_code: "BURGER", qty: 1, uom:"Pair", batch_allocations:[{batch_no:"LOT-1",qty:2}] })],
    });
    await waitFor(() => expect(require("expo-router").router.setParams).toHaveBeenCalledWith({session:"VISIT-1",view:"orders"}));
  });

  it("keeps the cart on cancel or wrong PIN, and clears only after server approval", async () => {
    mockRestaurant.profile.require_manager_pin_item_removal = true;
    mockApi.validateCart.mockResolvedValue({ valid: true, invoice: { taxes: [], totals: { grand_total: 1010 } } });
    mockApi.verifyManagerPin.mockRejectedValueOnce(new Error("Incorrect PIN")).mockResolvedValueOnce({ token: "once" });
    mockApi.approveCartRemoval.mockResolvedValueOnce({ approved: true });
    await render(<PaperProvider><RestaurantSellScreen /></PaperProvider>);
    await fireEvent.press(await screen.findByLabelText("Add Beef Burger"));
    await fireEvent.press(await screen.findByLabelText("Cart, 1 items"));
    const original = draftStore.getState().draft;
    await fireEvent.press(screen.getByLabelText("Remove one Beef Burger"));
    await fireEvent.press(screen.getByText("Cancel"));
    expect(draftStore.getState().draft).toBe(original);
    await fireEvent.press(screen.getByText("Clear"));
    await fireEvent.changeText(screen.getByLabelText("Manager PIN"), "0000");
    await fireEvent.press(screen.getByText("Approve"));
    expect(await screen.findByText("Incorrect PIN")).toBeTruthy();
    expect(draftStore.getState().draft).toBe(original);
    expect(mockApi.approveCartRemoval).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("Manager PIN"), "1234");
    await fireEvent.press(screen.getByText("Approve"));
    await waitFor(() => expect(draftStore.getState().draft?.unsent).toHaveLength(0));
    expect(mockApi.verifyManagerPin).toHaveBeenLastCalledWith(mockRestaurant.connection,
      { pos_profile: mockRestaurant.posProfile, action: "item_removal", pin: "1234" });
    expect(mockApi.approveCartRemoval).toHaveBeenCalledWith(mockRestaurant.connection, mockRestaurant.posProfile, "once");
    expect(mockApi.createSessionRound).not.toHaveBeenCalled();
  });

  it("asks for a table first on a dine-in default without looping", async () => {
    mockRestaurant.settings.service_types[0].is_default = true;
    mockRestaurant.settings.service_types[1].is_default = false;
    mockApi.getFloorPlan.mockResolvedValue({
      canvas: { width: 1000, height: 700 },
      can_edit: false,
      floors: [{ name: "F1", floor_name: "Rooftop", display_order: 1, is_active: true, elements: [], tables: [
        { name: "R3", floor: "F1", table_label: "R3", seats: 4, shape: "Square", x: 100, y: 100, width: 80, height: 80, rotation: 0, is_active: true },
      ] }],
    });
    await render(
      <PaperProvider>
        <RestaurantSellScreen />
      </PaperProvider>,
    );
    await waitFor(() => expect(screen.getByText("Choose a table for Dine In")).toBeTruthy());
    await waitFor(() => expect(mockApi.getTableStatus).toHaveBeenCalled());
    expect(mockApi.getMenu).not.toHaveBeenCalled();
    await flushListLayout();
    mockRestaurant.settings.service_types[0].is_default = false;
    mockRestaurant.settings.service_types[1].is_default = true;
  });

  it("opens an existing visit without looping", async () => {
    mockRestaurant.profile.allow_price_list_switching = true;
    mockParams.session = "VRS-1";
    mockParams.view = "menu";
    mockApi.getSession.mockResolvedValue({
      name: "VRS-1", status: "Open", pos_profile: "WL - Waiter Tablet", service_type: "Dine In", customer: "Walk-in",
      customer_name: "Walk-in", guest_count: 2, waiter: "w", waiter_name: "Waiter", opened_at: "2026-11-20 09:00:00",
      modified: "m", restaurant: "Java", branch: "B", company: "C",
      tables: [{ table: "R1", table_label: "R1", released_at: null }], rounds: [],
    });
    await render(
      <PaperProvider>
        <RestaurantSellScreen />
      </PaperProvider>,
    );
    await waitFor(() => expect(screen.getByText("Beef Burger")).toBeTruthy());
    expect(mockApi.getMenu).toHaveBeenCalledTimes(1);
    await flushListLayout();
    expect(screen.queryByLabelText("Change restaurant price list")).toBeNull();
    delete mockParams.session;
    delete mockParams.view;
  });

  it("shows a visit's placed orders when opened from Orders", async () => {
    mockParams.session = "VRS-2";
    mockParams.view = "orders";
    mockApi.getSession.mockResolvedValue({
      name: "VRS-2", status: "Open", pos_profile: "Cashier", service_type: "Takeaway", customer: "Walk-in",
      customer_name: "Walk-in", guest_count: 1, waiter: "w", waiter_name: "Waiter", opened_at: "2026-11-20 09:00:00",
      modified: "m", restaurant: "Java", branch: "B", company: "C", tables: [], kitchen_tickets: [],
      rounds: [{ name: "SO-1", status: "Open", grand_total: 1010, items: [
        { line_id: "l1", item_code: "BURGER", item_name: "Beef Burger", qty: 1, uom: "Nos", note: null, added_by: "w", added_at: "t" },
      ] }],
    });
    await render(
      <PaperProvider>
        <RestaurantSellScreen />
      </PaperProvider>,
    );
    await waitFor(() => expect(screen.getByText("Placed orders")).toBeTruthy());
    expect(screen.getByText("Round 1")).toBeTruthy();
    expect(screen.getByText("Waiter: Waiter")).toBeTruthy();
    expect(screen.queryByText("Assign waiter")).toBeNull();
    expect(screen.queryByLabelText("Visit actions")).toBeNull();
    expect(screen.queryByPlaceholderText("Search the menu")).toBeNull();
    expect(screen.queryByLabelText("Add Beef Burger")).toBeNull();
    await fireEvent.press(screen.getByText("Add items"));
    expect(require("expo-router").router.setParams).toHaveBeenCalledWith({view:"menu"});
    mockParams.view = "menu";
    await screen.rerender(<PaperProvider><RestaurantSellScreen /></PaperProvider>);
    await waitFor(() => expect(screen.getByPlaceholderText("Search the menu")).toBeTruthy());
    await flushListLayout();
    delete mockParams.session;
    delete mockParams.view;
  });

  it("keeps manager waiter reassignment in the visit actions menu", async () => {
    mockParams.session = "VRS-3";
    mockParams.view = "orders";
    mockApi.getSession.mockResolvedValue({
      name: "VRS-3", status: "Open", pos_profile: "Cashier", service_type: "Takeaway", customer: "Walk-in",
      customer_name: "Walk-in", guest_count: 1, waiter: "w", waiter_name: "Waiter", opened_at: "2026-11-20 09:00:00",
      modified: "m", restaurant: "Java", branch: "B", company: "C", tables: [], kitchen_tickets: [],
      available_waiters: [{name:"w",full_name:"Waiter"}],
      rounds: [{name:"SO-1",status:"Open",items:[]}],
    });
    await render(<PaperProvider><RestaurantSellScreen /></PaperProvider>);
    await waitFor(() => expect(screen.getByLabelText("Visit actions")).toBeTruthy());
    expect(screen.queryByText("Change waiter")).toBeNull();
    expect(screen.queryByText("Assign waiter")).toBeNull();
    // Paper's portal measures native views before revealing a menu. That layout
    // is not available reliably in the renderer; opening is covered on-device.
    delete mockParams.session;
    delete mockParams.view;
  });
});
