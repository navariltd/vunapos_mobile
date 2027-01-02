import { act, renderHook, waitFor } from "@testing-library/react-native";

import { RestaurantApiError } from "@/features/restaurant/api/restaurantClient";
import { activeDraftFor, defaultCustomer, roundDraftFor, useSellController } from "@/features/restaurant/hooks/useSellController";
import { createDraftStore, draftStore, type DraftStore } from "@/features/restaurant/state/draftStore";
import { restaurantDraftJournal } from "@/features/restaurant/state/draftJournal";

const mockDisk = new Map<string, string>();
jest.mock("expo-sqlite/kv-store", () => ({
  getItemSync: (key: string) => mockDisk.get(key) ?? null,
  setItemSync: (key: string, value: string) => mockDisk.set(key, value),
  removeItemSync: (key: string) => mockDisk.delete(key),
}));

jest.mock("expo-router", () => ({ useIsFocused: () => true }));

const mockApi = {
  approveCartRemoval: jest.fn(),
  getMenu: jest.fn(),
  validateCart: jest.fn(),
  openSession: jest.fn(),
  createSessionRound: jest.fn(),
  recoverSessionRound: jest.fn(),
};
jest.mock("@/features/restaurant/api/restaurantApi", () => ({
  approveCartRemoval: (...args: unknown[]) => mockApi.approveCartRemoval(...args),
  getMenu: (...args: unknown[]) => mockApi.getMenu(...args),
  validateCart: (...args: unknown[]) => mockApi.validateCart(...args),
  openSession: (...args: unknown[]) => mockApi.openSession(...args),
  createSessionRound: (...args: unknown[]) => mockApi.createSessionRound(...args),
  recoverSessionRound: (...args: unknown[]) => mockApi.recoverSessionRound(...args),
}));

const mockRestaurant = {
  cartStore: undefined as DraftStore | undefined,
  connection: { companyUrl: "https://vuna.example.com", sessionId: "sid" },
  posProfile: "Nairobi",
  profile: { name: "Nairobi", allow_price_list_switching:false, currency:"KES", allowed_price_lists:[{name:"Wholesale",currency:"KES"},{name:"USD",currency:"USD"}], allow_rate_change:false, allow_discount_change:false, ask_walkin_kra_pin:true, require_manager_pin_item_removal: false, default_customer: { customer: "Walk-in", customer_name: "Walk-in",is_walkin:true } },
  settings: {
    service_types: [
      { name: "Dine In", service_type_name: "Dine In", requires_table: true, display_order: 1, is_default: true },
      { name: "Takeaway", service_type_name: "Takeaway", requires_table: false, display_order: 2, is_default: false },
    ],
    allow_multiple_orders_per_table: false,
    require_manager_pin_order_cancel: false,
  },
};
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant: () => mockRestaurant,
}));

const biryani = { item_code: "BIRYANI", item_name: "Chicken Biryani", uom: "Plate", rate: 950, menu_category: null };
const invoice = { doctype: "Sales Order", name: "", docstatus: 0, items: [], totals: { grand_total: 1900 } };

async function setup() {
  return renderHook(() => useSellController({ sessionName: null, session: null }));
}

describe("restaurant sell controller", () => {
  beforeEach(() => {
    mockDisk.clear();
    mockRestaurant.cartStore = undefined;
    mockRestaurant.profile.require_manager_pin_item_removal = false;
    mockRestaurant.profile.allow_rate_change = false;
    mockRestaurant.profile.allow_discount_change = false;
    mockRestaurant.profile.allow_price_list_switching = false;
    jest.clearAllMocks();
    mockApi.recoverSessionRound.mockResolvedValue({ session: null, order: null });
    draftStore.reset();
    mockApi.getMenu.mockResolvedValue({ items: [biryani], categories: [] });
    mockApi.validateCart.mockResolvedValue({ valid: true, qsr_items: [], invoice });
  });

  it("starts a new sale on the default service type and customer, asking for a table", async () => {
    const { result } = await setup();
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    expect(result.current.draft).toMatchObject({ service_type: "Dine In", table: null });
    expect(result.current.header?.customer).toBe("Walk-in");
    expect(result.current.needsTable).toBe(true);
    expect(mockApi.getMenu).not.toHaveBeenCalled();
  });

  it("takes the last two portions locally and rejects the third before changing the draft", async () => {
    mockApi.getMenu.mockResolvedValue({pos_profile:"Nairobi", service_type:"Dine In", table:"T4",
      items:[biryani], stock_snapshot:{version:1,expires:Date.now()+60000,balances:{rice:2},
        items:{BIRYANI:{units:{Plate:1},base:{rice:1},options:{},limits:{}}}}});
    const { result } = await setup();
    await act(async () => { await result.current.chooseTable({name:"T4",table_label:"4"}); });
    await waitFor(() => expect(result.current.menu.menu?.stock_snapshot).toBeTruthy());
    await act(async () => {
      await Promise.all([result.current.addItem(biryani), result.current.addItem(biryani), result.current.addItem(biryani)]);
    });
    expect(mockApi.validateCart).not.toHaveBeenCalled();
    expect(result.current.draft?.unsent[0].qty).toBe(2);
    expect(result.current.error).toMatch(/not enough stock/i);
  });

  it("does not queue a second dish when the first pending tap uses the last stock", async () => {
    const { result } = await setup();
    await act(async () => { await result.current.chooseTable({ name: "T4", table_label: "4" }); });
    const last = { ...biryani, is_stock_item: true, actual_qty: 1, stock_uom: "Plate" };
    const accepted = jest.fn();
    await act(async () => { await Promise.all([result.current.addItem(last, undefined, accepted), result.current.addItem(last, undefined, accepted)]); });
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(mockApi.validateCart).toHaveBeenCalledTimes(1);
    expect(result.current.draft?.unsent[0].qty).toBe(1);
    expect(result.current.error).toContain("Only 1 Plate");
  });

  it("loads the menu once a table is chosen and commits only validated items", async () => {
    const { result } = await setup();
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    await act(async () => {
      await result.current.chooseTable({ name: "T4", table_label: "4" });
    });
    await waitFor(() => expect(mockApi.getMenu).toHaveBeenCalled());
    expect(mockApi.getMenu.mock.calls[0][1]).toMatchObject({ service_type: "Dine In", table: "T4" });

    await act(async () => {
      await result.current.addItem(biryani as never);
    });
    expect(result.current.draft?.unsent).toEqual([expect.objectContaining({ item_code: "BIRYANI", qty: 1 })]);
    expect(result.current.pricedInvoice).toEqual(invoice);

    mockApi.validateCart.mockRejectedValueOnce(new RestaurantApiError("Out of rice", { code: "INSUFFICIENT_STOCK" }));
    await act(async () => {
      await result.current.addItem(biryani as never);
    });
    expect(result.current.draft?.unsent[0].qty).toBe(1);
  });

  it("counts repeat taps immediately without placing or persisting unchecked dishes", async () => {
    const {result} = await setup();
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    await act(async () => { await result.current.chooseTable({name:"T4",table_label:"4"}); });
    let confirm!: () => void;
    mockApi.validateCart
      .mockImplementationOnce(() => new Promise(resolve => { confirm = () => resolve({valid:true,invoice}); }))
      .mockRejectedValueOnce(new RestaurantApiError("Out of rice", {code:"INSUFFICIENT_STOCK"}));
    let taps!: Promise<void>[];
    await act(async () => { taps = [result.current.addItem(biryani), result.current.addItem(biryani)]; });
    expect(result.current.pendingQuantities.get("BIRYANI")).toBe(2);
    expect(result.current.pendingCount).toBe(2);
    expect(draftStore.getState().draft?.unsent).toEqual([]);
    expect(await result.current.placeOrder()).toBeNull();
    expect(mockApi.openSession).not.toHaveBeenCalled();
    expect(mockApi.createSessionRound).not.toHaveBeenCalled();
    await act(async () => { confirm(); await Promise.all(taps); });
    expect(result.current.pendingCount).toBe(0);
    expect(result.current.quantities.get("BIRYANI")).toBe(1);
    expect(result.current.error).toBe("Out of rice");
  });

  it("validates a unit change on the same line and keeps the last accepted unit on rejection", async () => {
    const item = {...biryani, uoms:[
      {uom:"Plate",conversion_factor:1},{uom:"Tray",conversion_factor:4,rate:3200}
    ]};
    mockApi.getMenu.mockResolvedValue({items:[item],categories:[]});
    const {result}=await setup();
    await act(async()=>{await result.current.chooseTable({name:"T4",table_label:"4"})});
    await waitFor(()=>expect(result.current.menu.menu?.items).toEqual([item]));
    await act(async()=>{await result.current.addItem(item)});
    const id=result.current.draft!.unsent[0].line_id;
    await act(async()=>{await result.current.setUom(id,"Tray")});
    expect(mockApi.validateCart.mock.lastCall?.[1].items).toEqual([expect.objectContaining({line_id:id,uom:"Tray",qty:1})]);
    expect(result.current.localSubtotal).toBe(3200);
    mockApi.validateCart.mockRejectedValueOnce(new RestaurantApiError("Unavailable"));
    await act(async()=>{await result.current.setUom(id,"Plate")});
    expect(result.current.draft?.unsent[0].uom).toBe("Tray");
    mockApi.openSession.mockResolvedValueOnce({name:"VISIT-1",rounds:[]});
    mockApi.createSessionRound.mockResolvedValueOnce({name:"SO-1"});
    await act(async()=>{await result.current.placeOrder()});
    expect(mockApi.createSessionRound.mock.lastCall?.[1].items).toEqual([
      expect.objectContaining({line_id:id,uom:"Tray",qty:1}),
    ]);
  });

  it.each([["discount_percentage",10,855],["discount_amount",50,900],["rate",0,0]] as const)(
    "validates and places a %s override without repricing subsequent taps",async(type,value,total)=>{
      const {result}=await setup();
      await act(async()=>{await result.current.chooseTable({name:"T4",table_label:"4"})});
      await act(async()=>{await result.current.addItem(biryani)});
      const id=result.current.draft!.unsent[0].line_id;
      const override={type,value};
      const calls=mockApi.validateCart.mock.calls.length;
      await act(async()=>{await result.current.setPricing(id,override)});
      expect(mockApi.validateCart).toHaveBeenCalledTimes(calls);
      expect(result.current.draft?.unsent[0].pricing_override).toBeUndefined();
      mockRestaurant.profile.allow_rate_change=type==="rate";
      mockRestaurant.profile.allow_discount_change=type!=="rate";
      await act(async()=>{await result.current.setPricing(id,override)});
      expect(mockApi.validateCart.mock.lastCall?.[1].items[0].pricing_override).toEqual(override);
      expect(result.current.localSubtotal).toBe(total);
      mockApi.validateCart.mockRejectedValueOnce(new RestaurantApiError("Denied"));
      await act(async()=>{await result.current.setPricing(id,undefined)});
      expect(result.current.draft?.unsent[0].pricing_override).toEqual(override);
      await act(async()=>{await result.current.addItem(biryani)});
      mockApi.openSession.mockResolvedValueOnce({name:"VISIT-1",rounds:[]});
      mockApi.createSessionRound.mockResolvedValueOnce({name:"SO-1"});
      await act(async()=>{await result.current.placeOrder()});
      const lines=mockApi.createSessionRound.mock.lastCall?.[1].items;
      expect(lines).toHaveLength(2);
      expect(lines[1]).toMatchObject({line_id:id,pricing_override:override});
      expect(lines[0].pricing_override).toBeUndefined();
  });

  it.each(["batch", "serial"])("validates %s selections before placement and requires review after quantity changes", async kind => {
    const item = {...biryani, has_batch_no:true, has_serial_no:kind === "serial"};
    const allocation = kind === "serial" ? {serial_allocations:[{serial_no:"SN1",batch_no:"B"}]}
      : {batch_allocations:[{batch_no:"B",qty:1}]};
    mockApi.getMenu.mockResolvedValue({items:[item],categories:[]});
    const {result}=await setup();
    await act(async()=>{await result.current.chooseTable({name:"T4",table_label:"4"})});
    await act(async()=>{await result.current.addItem(item)});
    const id=result.current.draft!.unsent[0].line_id;
    const original=result.current.draft;
    mockApi.validateCart.mockRejectedValueOnce(new RestaurantApiError("Stock changed"));
    await act(async()=>{await result.current.setTracking(id,allocation)});
    expect(result.current.draft).toBe(original);
    await act(async()=>{await result.current.setTracking(id,allocation)});
    expect(mockApi.validateCart.mock.lastCall?.[1].items[0]).toMatchObject(allocation);
    await act(async()=>{await result.current.addItem(item)});
    expect(result.current.draft?.unsent).toHaveLength(2);
    await act(async()=>{await result.current.setQty(id,2)});
    await act(async()=>{await result.current.placeOrder()});
    expect(mockApi.openSession).not.toHaveBeenCalled();
    await act(async()=>{await result.current.setQty(id,1)});
    await act(async()=>{await result.current.setTracking(id,allocation)});
    mockApi.openSession.mockResolvedValueOnce({name:"VISIT-1",rounds:[]});
    mockApi.createSessionRound.mockResolvedValueOnce({name:"SO-1"});
    await act(async()=>{await result.current.placeOrder()});
    const placed = mockApi.createSessionRound.mock.lastCall?.[1].items;
    expect(placed.find((row:{line_id:string})=>row.line_id===id)).toMatchObject(allocation);
    expect(placed.find((row:{line_id:string})=>row.line_id!==id)).not.toHaveProperty(Object.keys(allocation)[0]);
  });

  it("validates the whole round before replacing its price list and opening the visit", async () => {
    mockRestaurant.profile.allow_price_list_switching=true;
    mockRestaurant.profile.allow_rate_change=true;
    const {result}=await setup();
    await act(async()=>{await result.current.chooseTable({name:"T4",table_label:"4"})});
    await act(async()=>{await result.current.addItem(biryani)});
    await act(async()=>{await result.current.setPricing(result.current.draft!.unsent[0].line_id,{type:"rate",value:100})});
    const original=result.current.draft;
    const checks=mockApi.validateCart.mock.calls.length;
    await act(async()=>{await result.current.selectPriceList("USD")});
    expect(mockApi.validateCart).toHaveBeenCalledTimes(checks);
    mockApi.validateCart.mockRejectedValueOnce(new RestaurantApiError("Price list disabled"));
    await act(async()=>{await result.current.selectPriceList("Wholesale")});
    expect(result.current.draft).toBe(original);
    await act(async()=>{await result.current.selectPriceList("Wholesale")});
    expect(mockApi.validateCart.mock.lastCall?.[1].price_list).toBe("Wholesale");
    expect(result.current.draft?.unsent[0].pricing_override).toBeUndefined();
    expect(mockApi.getMenu.mock.lastCall?.[1].price_list).toBe("Wholesale");
    await act(async()=>{await result.current.selectPriceList(undefined)});
    expect(mockApi.validateCart.mock.lastCall?.[1].price_list).toBeUndefined();
    await act(async()=>{await result.current.selectPriceList("Wholesale")});
    mockApi.openSession.mockResolvedValueOnce({name:"VISIT-1",rounds:[]});
    mockApi.createSessionRound.mockResolvedValueOnce({name:"SO-1"});
    await act(async()=>{await result.current.placeOrder()});
    expect(mockApi.openSession.mock.lastCall?.[1].price_list).toBe("Wholesale");
  });

  it("opens the visit once and reuses it when retrying a failed round", async () => {
    const { result } = await setup();
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    await act(async () => {
      await result.current.chooseTable({ name: "T4", table_label: "4" });
    });
    await act(async () => {
      await result.current.addItem(biryani as never);
    });

    const visit = { name: "VRS-1", pos_profile: "Nairobi", service_type: "Dine In", customer: "Walk-in", customer_name: "Walk-in", guest_count: 0, tables: [{ table: "T4", table_label: "4", released_at: null }], rounds: [] };
    mockApi.openSession.mockResolvedValue(visit);
    await act(async()=>{expect(result.current.setDraftReceiptPin("A123456789Z")).toBe(true)});
    mockApi.createSessionRound.mockRejectedValueOnce(new RestaurantApiError("Offline", { isConnection: true }));
    let name: string | null = "unset";
    await act(async () => {
      name = await result.current.placeOrder();
    });
    expect(name).toBeNull();
    expect(result.current.draft?.unsent).toHaveLength(1);

    mockApi.createSessionRound.mockResolvedValueOnce({ name: "SO-1" });
    await act(async () => {
      name = await result.current.placeOrder();
    });
    expect(name).toBe("VRS-1");
    expect(mockApi.openSession).toHaveBeenCalledTimes(1);
    expect(mockApi.openSession.mock.calls[0][1].receipt_kra_pin).toBe("A123456789Z");
    const roundKeys = mockApi.createSessionRound.mock.calls.map((call) => call[1].idempotency_key);
    expect(new Set(roundKeys).size).toBe(1);
    expect(draftStore.getState().draft).toMatchObject({ restaurant_session: "VRS-1", unsent: [] });
  });

  it("restores an interrupted placement after restart and accepts its receipt without sending another ticket", async () => {
    const journal = restaurantDraftJournal("cafe/waiter/till");
    mockRestaurant.cartStore = createDraftStore(undefined, journal);
    const first = await setup();
    await act(async () => { await first.result.current.chooseTable({ name: "T4", table_label: "4" }); });
    await act(async () => { await first.result.current.addItem(biryani as never); });
    const visit = { name: "VRS-2", pos_profile: "Nairobi", tables: [], service_type: "Dine In", rounds: [] };
    mockApi.openSession.mockResolvedValue(visit);
    mockApi.createSessionRound.mockRejectedValueOnce(new RestaurantApiError("Lost reply", { isConnection: true }));
    await act(async () => { await first.result.current.placeOrder(); });
    await first.unmount();
    expect(restaurantDraftJournal("cafe/other/till").read(null)).toBeNull();
    expect(journal.read("VRS-other")).toBeNull();
    mockRestaurant.cartStore = createDraftStore(undefined, journal);
    const second = await setup();
    expect(second.result.current.draft?.unsent[0].item_code).toBe("BIRYANI");
    mockApi.recoverSessionRound.mockResolvedValueOnce({ session: visit, order: { name: "SO-2" } });
    await act(async () => { expect(await second.result.current.placeOrder()).toBe("VRS-2"); });
    expect(mockApi.recoverSessionRound.mock.calls[0][1]).toMatchObject(mockApi.createSessionRound.mock.calls[0][1]);
    expect(mockApi.openSession).toHaveBeenCalledTimes(1);
    expect(mockApi.createSessionRound).toHaveBeenCalledTimes(1);
    expect(journal.read(null)).toBeNull();
  });

  it("guards zero quantity and ignores late approvals for a changed or cancelled cart", async () => {
    mockRestaurant.profile.require_manager_pin_item_removal = true;
    const { result } = await setup();
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    await act(async () => { await result.current.chooseTable({ name: "T4", table_label: "4" }); });
    await act(async () => { await result.current.addItem(biryani as never); });
    const before = result.current.draft!;
    await act(async () => { await result.current.setQty(before.unsent[0].line_id, 0); });
    expect(result.current.removalDescription).toContain("Chicken Biryani");
    const staleApproval = result.current.approveRemoval;
    await act(async () => { result.current.cancelRemoval(); });
    await act(async () => { await staleApproval("cancelled"); });
    expect(mockApi.approveCartRemoval).not.toHaveBeenCalled();
    expect(result.current.draft).toBe(before);
    const leave = jest.fn();
    await act(async () => { result.current.discardAndContinue(leave); });
    mockApi.approveCartRemoval.mockRejectedValueOnce(new Error("Expired token"));
    await act(async () => { await result.current.approveRemoval("expired"); });
    expect(leave).not.toHaveBeenCalled();
    expect(result.current.draft).toBe(before);
    await act(async () => { result.current.discardAndContinue(leave); });
    mockApi.approveCartRemoval.mockImplementationOnce(async () => {
      draftStore.updateDraft(current => ({ ...current }));
      return { approved: true };
    });
    await act(async () => { await result.current.approveRemoval("changed"); });
    expect(result.current.draft?.unsent).toEqual(before.unsent);
    expect(leave).not.toHaveBeenCalled();
  });

  it("removes immediately without an approval call when the profile setting is off", async () => {
    const { result } = await setup();
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    await act(async () => { await result.current.chooseTable({ name: "T4", table_label: "4" }); });
    await act(async () => { await result.current.addItem(biryani as never); });
    await act(async () => { result.current.removeLine(result.current.draft!.unsent[0].line_id); });
    expect(result.current.draft?.unsent).toHaveLength(0);
    expect(result.current.removalDescription).toBeUndefined();
    expect(mockApi.approveCartRemoval).not.toHaveBeenCalled();
  });

  it("asks for kitchen stations when routing is missing", async () => {
    const { result } = await setup();
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    await act(async () => {
      await result.current.chooseTable({ name: "T4", table_label: "4" });
    });
    mockApi.validateCart.mockRejectedValueOnce(
      new RestaurantApiError("Choose a station", {
        code: "KITCHEN_ROUTING_REQUIRED",
        meta: {
          items: [{ item_code: "BIRYANI", item_group: "Mains", reason: "missing", candidates: [] }],
          stations: [{ name: "KS-1", station_name: "Hot Kitchen" }],
        },
      }),
    );
    await act(async () => {
      await result.current.addItem(biryani as never);
    });
    expect(result.current.routingIssue?.stations).toEqual([{ name: "KS-1", station_name: "Hot Kitchen" }]);

    await act(async () => {
      await result.current.applyKitchenRouting({ BIRYANI: "KS-1" });
    });
    expect(result.current.draft?.kitchen_routing).toEqual({ BIRYANI: "KS-1" });
    expect(result.current.draft?.unsent).toHaveLength(1);
  });
});

describe("visit rounds", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    draftStore.reset();
    mockApi.getMenu.mockResolvedValue({ items: [], categories: [] });
  });

  it("takes a round on a visit opened from another profile without looping", async () => {
    const visit = {
      name: "VRS-9",
      status: "Open",
      pos_profile: "WL - Waiter Tablet",
      service_type: "Dine In",
      customer: "Walk-in",
      customer_name: "Walk-in",
      guest_count: 2,
      tables: [{ table: "R1", table_label: "R1", released_at: null }],
      rounds: [],
    };
    const { result } = await renderHook(() => useSellController({ sessionName: "VRS-9", session: visit as never }));
    await waitFor(() => expect(result.current.draft).not.toBeNull());
    expect(result.current.draft).toMatchObject({ restaurant_session: "VRS-9", pos_profile: "Nairobi", table: "R1" });
    expect(roundDraftFor(visit as never, "Nairobi", "k").pos_profile).toBe("Nairobi");
  });
});

describe("sell helpers", () => {
  it("normalises the profile's default customer", () => {
    expect(defaultCustomer("Walk-in")).toEqual({ customer: "Walk-in", customer_name: "Walk-in" });
    expect(defaultCustomer(null)).toBeNull();
  });

  it("only shows a draft for its own visit and profile", () => {
    const draft = { pos_profile: "Nairobi", order: null, restaurant_session: "VRS-1" } as never;
    expect(activeDraftFor(draft, "VRS-1", "Nairobi")).toBe(draft);
    expect(activeDraftFor(draft, null, "Nairobi")).toBeNull();
    expect(activeDraftFor(draft, "VRS-1", "Other")).toBeNull();
  });
});
