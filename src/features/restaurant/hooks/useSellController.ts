import { useEffect, useMemo, useRef, useState } from "react";
import { stockShortage } from "@/features/pos/stockAvailability";
import { checkRound } from "../logic/stockSnapshot";

import { approveCartRemoval, createSessionRound, getMenu, getSession, openSession, previewCart, recoverSessionRound, validateCart } from "@/features/restaurant/api/restaurantApi";
import { restaurantErrorCode, restaurantErrorMessage, RestaurantApiError } from "@/features/restaurant/api/restaurantClient";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { useRestaurantPin } from "@/features/restaurant/context/RestaurantPin";
import { useMenu } from "@/features/restaurant/hooks/useMenu";
import { newId } from "@/features/restaurant/logic/ids";
import { parseKitchenRoutingIssue } from "@/features/restaurant/logic/kitchenRouting";
import {
  addMenuItem,
  draftSubtotal,
  effectiveHeader,
  itemQuantities,
  invalidateTracking,
  newOrderDraft,
  planSave,
  removeUnsent,
  setContext,
  setHeader,
  setUnsentNote,
  setUnsentQty,
  type OrderDraft,
} from "@/features/restaurant/logic/orderDraft";
import { newSessionRound } from "@/features/restaurant/logic/sessionDraft";
import { tableSelectionRequired } from "@/features/restaurant/logic/tableContext";
import { sortedServiceTypes } from "@/features/restaurant/logic/tableStatus";
import { ValidatedDraftQueue } from "@/features/restaurant/logic/validatedDraftQueue";
import { currentPricedInvoice, draftStore as orderSignals, useDraftState } from "@/features/restaurant/state/draftStore";
import type {
  KitchenRoutingIssue,
  MenuItemDTO,
  OrderLineInput,
  LineTracking,
  RestaurantDefaultCustomer,
  RestaurantSessionDTO,
  SelectedModifier,
  ServiceType,
} from "@/features/restaurant/types";

const ROUTING_CODES = ["KITCHEN_ROUTING_REQUIRED", "INVALID_KITCHEN_STATION"];
const MENU_RELOAD_CODES = ["INVALID_MODIFIERS", "MENU_ITEM_NOT_AVAILABLE", "ADDON_PRICE_REQUIRED"];

export function defaultCustomer(value: RestaurantDefaultCustomer | string | null | undefined): RestaurantDefaultCustomer | null {
  if (!value) return null;
  return typeof value === "string" ? { customer: value, customer_name: value } : value;
}

/**
 * A visit's next round, taken on this device's profile. The visit may have been
 * opened on another profile (a waiter tablet, a kiosk); the round is still sent
 * with the signed-in user's profile, so the draft must carry that profile too.
 */
export function roundDraftFor(session: RestaurantSessionDTO, posProfile: string, key: string): OrderDraft {
  return { ...newSessionRound(session, key), pos_profile: posProfile };
}

/** The draft that belongs on screen: a session's next round, or a new (unopened) order. */
export function activeDraftFor(draft: OrderDraft | null, sessionName: string | null, posProfile: string) {
  if (!draft || draft.pos_profile !== posProfile) return null;
  if (sessionName) return draft.restaurant_session === sessionName ? draft : null;
  return !draft.order && !draft.restaurant_session ? draft : null;
}

/**
 * The Sell screen's controller: the round being taken (new order or a visit's
 * next round), its service type and table, the menu for that context, and cart
 * edits that are checked against the server (stock and kitchen routing) before
 * they are accepted.
 */
export function useSellController({
  sessionName,
  session,
}: {
  sessionName: string | null;
  session: RestaurantSessionDTO | null;
}) {
  const restaurant = useRestaurant();
  const pin = useRestaurantPin(restaurant.profile.enable_salesperson_pin && !restaurant.kitchenOnly);
  const { connection, posProfile, profile } = restaurant;
  const serviceTypes = sortedServiceTypes(restaurant.settings.service_types);
  const draftStore = restaurant.cartStore ?? orderSignals;
  const storeDraft = useDraftState((state) => state.draft, draftStore);
  const pricedInvoice = useDraftState(currentPricedInvoice, draftStore);
  const draft = activeDraftFor(storeDraft, sessionName, posProfile);

  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  // Display only. Never journal, price, or place an unvalidated tap.
  type PendingAdd = {
    item: string; factor: number; key: string; table: OrderDraft["table"]; service: string; store: typeof draftStore;
  };
  const liveAdds = useRef(new Map<symbol, PendingAdd>());
  const [pendingAdds, setPendingAdds] = useState(() => new Map<symbol, PendingAdd>());
  const [routingIssue, setRoutingIssue] = useState<KitchenRoutingIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  // Opening a visit and sending its first round are separate requests. Keep the
  // opened visit (by draft key) so a retry after a failed round does not open another.
  const openedVisit = useRef<{ key: string; session: RestaurantSessionDTO } | null>(null);
  const queue = useRef(new ValidatedDraftQueue<OrderDraft>());
  // The visit a just-placed new order opened, until the screen switches to it,
  // so its next-round draft is not replaced by a fresh sale in between.
  const handoff = useRef<string | null>(null);
  const pendingEdit = useRef<((current: OrderDraft) => OrderDraft) | null>(null);
  type Removal = { before: OrderDraft; apply: () => void; description: string };
  const pendingRemoval = useRef<Removal | null>(null);
  const submittingRemoval = useRef<Removal | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  useEffect(() => {
    return () => {
      pendingRemoval.current = null;
      submittingRemoval.current = null;
      setRemoval(null);
    };
  }, [posProfile, sessionName, connection.companyUrl, connection.sessionId]);

  // An Open Orders link must not implicitly discard a different visit's protected cart.
  const protectedOtherDraft = !draft && (profile.require_manager_pin_item_removal || storeDraft?.placement) &&
    storeDraft?.pos_profile === posProfile && storeDraft.unsent.length ? storeDraft : null;

  // A new sale starts on the default service type with the profile's default customer.
  useEffect(() => {
    if (sessionName && handoff.current === sessionName) handoff.current = null;
    if (draft || protectedOtherDraft) return;
    if (!sessionName && handoff.current && storeDraft?.restaurant_session === handoff.current) return;
    const saved = draftStore.restore(sessionName);
    if (saved) { draftStore.setDraft(saved); return; }
    if (sessionName) {
      if (!session || session.name !== sessionName) return;
      const next = roundDraftFor(session, posProfile, newId());
      // Never set a draft this screen would not show: that would loop.
      if (activeDraftFor(next, sessionName, posProfile)) draftStore.setDraft(next);
      return;
    }
    const service = serviceTypes.find((row) => row.is_default) ?? serviceTypes[0];
    if (!service) return;
    const customer = defaultCustomer(profile.default_customer);
    draftStore.setDraft(
      {...newOrderDraft({
        pos_profile: posProfile,
        service_type: service.name,
        customer: customer?.customer,
        customer_name: customer?.customer_name,
        idempotency_key: newId(),
      }),can_scan_receipt_pin:Boolean(customer?.is_walkin && !customer.tax_id?.trim())},
    );
  }, [draft, protectedOtherDraft, posProfile, profile.default_customer, serviceTypes, session, sessionName, storeDraft, draftStore]);

  const serviceType: ServiceType | undefined = serviceTypes.find(
    (row) => row.name === (session?.service_type ?? draft?.service_type),
  );
  const needsTable = !session && tableSelectionRequired(serviceType?.requires_table, draft?.table);
  const header = draft ? effectiveHeader(draft) : null;
  const priceList = session?.selling_price_list || draft?.price_list;
  const menu = useMenu({
    serviceType: serviceType?.name,
    table: draft?.table,
    customer: session?.customer ?? header?.customer,
    priceList,
    enabled: Boolean(draft) && !needsTable,
  });
  const locallyChecked = useRef(new WeakSet<OrderDraft>());
  const stockChanged = !!draft && !menu.isStale && !Object.keys(draft.kitchen_routing ?? {}).length &&
    checkRound(menu.menu?.stock_snapshot, draft.unsent) === "short";
  useEffect(() => {
    if (!draft || !locallyChecked.current.has(draft)) return;
    const step = planSave(draft)[0];
    if (step?.kind !== "create" || !step.params.items.length) return;
    let active = true;
    const timer = setTimeout(() => {
      void previewCart(connection, { pos_profile: draft.pos_profile, service_type: draft.service_type,
        table: draft.table, customer: session?.customer ?? effectiveHeader(draft).customer,
        items: step.params.items, price_list: priceList }).then(invoice => {
        if (active && draftStore.getState().draft === draft) draftStore.accept(draft, invoice);
      }).catch(cause => { if (active && draftStore.getState().draft === draft)
        setError(restaurantErrorMessage(cause, "Could not confirm prices for this round.")); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [draft, connection, draftStore, priceList, session?.customer]);

  /**
   * Validate the entire candidate round, not just the tapped item: different items
   * and UOMs can consume the same last ingredient. Only accepted drafts are committed.
   */
  const checkedEdit = (edit: (current: OrderDraft) => OrderDraft, onAccepted?: () => void) => {
    if (draftStore.getState().draft?.placement || inFlight.current) {
      setError("Retry Place order to confirm the previous attempt before editing.");
      return Promise.resolve();
    }
    setError(null);
    const start = draftStore.getState().draft;
    return queue.current
      .enqueue({
        read: () => draftStore.getState().draft,
        commit: (next) => { onAccepted?.(); draftStore.setDraft(next); },
        edit,
        // A context change (service type, table, a new sale) supersedes the edit.
        blocked: () => {
          const current = draftStore.getState().draft;
          return (
            !current ||
            current.idempotency_key !== start?.idempotency_key ||
            current.service_type !== start?.service_type ||
            current.table !== start?.table
          );
        },
        changed: (pending) => setChecking(pending > 0),
        validate: async (next) => {
          const step = planSave(next)[0];
          if (step?.kind !== "create" || !step.params.items.length) {
            if (next.price_list !== start?.price_list && !next.unsent.length)
              await getMenu(connection,{pos_profile:next.pos_profile, service_type:next.service_type, table:next.table,
                customer:effectiveHeader(next).customer,price_list:next.price_list});
            return;
          }
          if (menu.menu && !menu.isStale && !menu.error && menu.menu.pos_profile === next.pos_profile &&
              menu.menu.service_type === next.service_type && (menu.menu.table ?? null) === (next.table ?? null) &&
              start?.price_list === next.price_list && !Object.keys(next.kitchen_routing ?? {}).length) {
            const verdict = checkRound(menu.menu.stock_snapshot, step.params.items);
            if (verdict === "short") throw new Error("Not enough stock for this quantity. Your cart has not changed.");
            if (verdict === "fits") { locallyChecked.current.add(next); return; }
          }
          const checked = await validateCart(connection, {
            pos_profile: next.pos_profile,
            service_type: next.service_type,
            table: next.table,
            customer: effectiveHeader(next).customer,
            items: step.params.items,
            kitchen_routing: next.kitchen_routing,
            price_list: session?.selling_price_list || next.price_list,
          });
          draftStore.accept(next, checked.invoice);
        },
      })
      .catch((caught: unknown) => {
        const code = restaurantErrorCode(caught);
        if (code && ROUTING_CODES.includes(code) && caught instanceof RestaurantApiError) {
          pendingEdit.current = edit;
          setRoutingIssue(parseKitchenRoutingIssue(caught.meta));
        }
        if (code && MENU_RELOAD_CODES.includes(code)) menu.reload();
        setError(restaurantErrorMessage(caught, "Could not check this item."));
        throw caught;
      });
  };

  const addItem = async (item: MenuItemDTO, modifiers?: SelectedModifier[], onAdded?: () => void) => {
    if (session && session.status !== "Open") return;
    const current = activeDraftFor(draftStore.getState().draft, sessionName, posProfile);
    if (!current || current.placement || inFlight.current || pendingRemoval.current) return;
    if (item.is_qsr && item.recipe_available === false) {
      setError(`Not enough ingredients for ${item.item_name}.`);
      return;
    }
    const factor = Number(item.conversion_factor || 1);
    if (!item.is_qsr && item.is_stock_item && !item.allow_negative_stock && item.actual_qty != null) {
      let needed = factor;
      for (const row of current.unsent) {
        if (row.item_code !== item.item_code) continue;
        const lineFactor = !row.uom || row.uom === item.uom ? factor :
          row.uom === item.stock_uom ? 1 : item.uoms?.find(unit => unit.uom === row.uom)?.conversion_factor;
        // Unknown conversion: defer to the full-round check.
        needed += row.qty * (lineFactor ?? NaN);
      }
      for (const add of liveAdds.current.values()) {
        if (add.store === draftStore && add.key === current.idempotency_key && add.table === current.table &&
            add.service === current.service_type && add.item === item.item_code) needed += add.factor;
      }
      const warning = stockShortage(item.item_name, needed, item.actual_qty, item.stock_uom);
      if (warning) { setError(warning); return; }
    }
    const tap = Symbol();
    liveAdds.current.set(tap, {
      item: item.item_code, factor, key: current.idempotency_key, table: current.table,
      service: current.service_type, store: draftStore,
    });
    setPendingAdds(new Map(liveAdds.current));
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      liveAdds.current.delete(tap);
      setPendingAdds(new Map(liveAdds.current));
    };
    try {
      await checkedEdit((current) => {
        const next = addMenuItem(
          current,
          { item_code: item.item_code, item_name: item.item_name, uom: item.uom, modifiers,
            stockSelection: !item.is_qsr && (item.has_batch_no || item.has_serial_no) ? {
              has_serial_no:item.has_serial_no, has_batch_no:item.has_batch_no, conversion_factor:item.conversion_factor,
              uom:item.uom, stock_uom:item.stock_uom, uoms:item.uoms,
            } : undefined },
          newId,
        );
        // Profiles that list new items first put the new line on top.
        if (profile.new_item_position !== "Bottom" && next.unsent.length > current.unsent.length) {
          return { ...next, unsent: [next.unsent[next.unsent.length - 1], ...next.unsent.slice(0, -1)] };
        }
        return next;
      }, () => { settle(); onAdded?.(); });
    } catch {
      /* checkedEdit reports the server's actionable error. */
    } finally {
      settle();
    }
  };

  function requestRemoval(lineId?: string, afterwards?: () => void) {
    const before = activeDraftFor(draftStore.getState().draft, sessionName, posProfile);
    if (!before?.unsent.length) { afterwards?.(); return; }
    if (before.placement) { setError("Retry Place order before discarding these items."); return; }
    if (pendingRemoval.current || inFlight.current) return;
    if (queue.current.pending) { setError("Wait for the cart update, then try again."); return; }
    const line = before.unsent.find(row => row.line_id === lineId);
    if (lineId !== undefined && !line) return;
    const apply = () => {
      draftStore.setDraft(line ? removeUnsent(before, line.line_id) : { ...before, unsent: [] });
      afterwards?.();
    };
    if (!profile.require_manager_pin_item_removal) { apply(); return; }
    const request = { before, apply,
      description: line ? `Remove ${line.item_name} from this cart?` : "Remove all unplaced items from this cart?" };
    pendingRemoval.current = request;
    setRemoval(request);
  }
  function cancelRemoval() {
    pendingRemoval.current = null;
    submittingRemoval.current = null;
    setRemoval(null);
  }
  async function approveRemoval(token: string) {
    // Bind even a late verification result to the request that opened its dialog.
    if (!removal || pendingRemoval.current !== removal || submittingRemoval.current === removal) return;
    const unchanged = () => draftStore.getState().draft === removal.before && !inFlight.current && !queue.current.pending;
    try {
      submittingRemoval.current = removal;
      if (!unchanged()) throw new Error("The cart changed. Review it before removing items.");
      const result = await approveCartRemoval(connection, posProfile, token);
      if (pendingRemoval.current !== removal) return;
      if (!result?.approved) throw new Error("Manager approval was not accepted.");
      if (!unchanged()) throw new Error("The cart changed. Review it before removing items.");
      removal.apply();
    } catch (caught) {
      if (pendingRemoval.current === removal) setError(restaurantErrorMessage(caught, "Approval failed. Your cart was not changed."));
    } finally {
      if (pendingRemoval.current === removal) cancelRemoval();
    }
  }
  const removeLine = (lineId: string) => requestRemoval(lineId);
  const priceListOptions = (profile.allowed_price_lists ?? []).filter(option =>
    !option.currency || !profile.currency || option.currency === profile.currency);
  const canSwitchPriceList = Boolean(profile.allow_price_list_switching && priceListOptions.length &&
    draft && !sessionName && !session && !draft.restaurant_session && !draft.opened_visit && !draft.placement && !draft.order);
  const selectPriceList = (name?:string) => {
    if (!canSwitchPriceList || needsTable || draftStore.getState().draft !== draft || (name !== undefined && !priceListOptions.some(row=>row.name===name))) {
      setError("This price list cannot be selected for this visit."); return Promise.resolve();
    }
    if (name === draft?.price_list) return Promise.resolve();
    return checkedEdit(current=>{
      if (current.opened_visit || current.restaurant_session || current.placement || current.order)
        throw new Error("An open visit keeps its original price list.");
      return {...current,price_list:name,unsent:current.unsent.map(line=>({...line,pricing_override:undefined}))};
    }).catch(()=>undefined);
  };
  const setQty = (lineId: string, qty: number) => qty === 0 ? removeLine(lineId) :
    checkedEdit((current) => setUnsentQty(current, lineId, qty)).catch(() => undefined);
  const duplicateLine = (lineId: string) => checkedEdit(current => {
    const source = current.unsent.find(line => line.line_id === lineId);
    if (!source) return current;
    const copy = { ...source, line_id: newId(), qty: 1, note: "", pricing_override: undefined,
      batch_allocations: undefined, serial_allocations: undefined, trackingNeedsReview: false };
    return { ...current, unsent: profile.new_item_position === "Bottom" ? [...current.unsent, copy] : [copy, ...current.unsent] };
  }).catch(() => undefined);
  const setUom = (lineId: string, uom: string) => checkedEdit(current => {
    const line = current.unsent.find(row => row.line_id === lineId);
    const item = menu.menu?.items.find(row => row.item_code === line?.item_code);
    if (!line || menu.isStale || !item?.uoms?.some(option => option.uom === uom && option.conversion_factor > 0))
      throw new Error("This selling unit is not available on the current menu.");
    return { ...current, unsent: current.unsent.map(row => row === line && row.uom !== uom ? {...invalidateTracking(row), uom, pricing_override:undefined} : row) };
  }).catch(() => undefined);
  const setTracking = (id: string, tracking: LineTracking) => checkedEdit(current => {
    const line = current.unsent.find(row => row.line_id === id);
    const listed = menu.menu?.items.find(row => row.item_code === line?.item_code);
    const item = listed ?? line?.stockSelection;
    if (!line || menu.isStale || !item || listed?.is_qsr || (!item.has_serial_no && !item.has_batch_no))
      throw new Error("Stock selection is not available for this item.");
    return {...current, unsent: current.unsent.map(row => row === line
      ? {...row, batch_allocations: tracking.batch_allocations, serial_allocations: tracking.serial_allocations, trackingNeedsReview: false} : row)};
  }).catch(() => undefined);
  const setPricing = (id: string, override?: OrderLineInput["pricing_override"]) => checkedEdit(current => {
    const line = current.unsent.find(row => row.line_id === id);
    if (!line || current.placement || (session && session.status !== "Open")) throw new Error("Only unplaced items can be repriced.");
    const kind = (override ?? line.pricing_override)?.type;
    if (!(kind === "rate" ? profile.allow_rate_change : profile.allow_discount_change))
      throw new Error("Your POS profile does not allow this price change.");
    if (override && (!Number.isFinite(override.value) || override.value < 0 || (kind === "discount_percentage" && override.value > 100)))
      throw new Error("Enter a valid rate or discount.");
    return {...current, unsent:current.unsent.map(row=>row === line ? {...row,pricing_override:override} : row)};
  }).catch(() => undefined);
  const setNote = (lineId: string, note: string) => draftStore.updateDraft((current) => setUnsentNote(current, lineId, note));
  const setOrderNote = (orderNote: string) => draftStore.updateDraft((current) => setHeader(current, { order_note: orderNote }));
  /** A new sale's customer and guests (an open visit changes these through update_session). */
  const setDraftCustomer = (customer: RestaurantDefaultCustomer) =>
    draftStore.updateDraft((current) => ({...setHeader(current, { customer: customer.customer, customer_name: customer.customer_name||customer.customer }),
      receipt_kra_pin:undefined,can_scan_receipt_pin:Boolean(customer.is_walkin && !customer.tax_id?.trim())}));
  const setDraftGuests = (pax: number) => draftStore.updateDraft((current) => setHeader(current, { pax }));
  const clearUnsent = () => requestRemoval();

  /** Before a visit opens, the service type and table can still change. */
  const chooseServiceType = (service: ServiceType) => {
    draftStore.updateDraft((current) =>
      setContext(current, {
        service_type: service.name,
        table: service.requires_table ? current.table : null,
        table_label: service.requires_table ? current.table_label : null,
      }),
    );
  };

  const chooseTable = (table: { name: string; table_label: string }) =>
    checkedEdit((current) =>
      setContext(current, { service_type: current.service_type, table: table.name, table_label: table.table_label }),
    );

  const clearTable = () =>
    draftStore.updateDraft((current) => setContext(current, { service_type: current.service_type, table: null, table_label: null }));


  /**
   * Send the waiting lines as a round: open the visit first if this is a new
   * order. Both calls carry idempotency keys, so retrying after a network
   * failure never duplicates the visit or the round. Returns the visit name.
   */
  const placeOrder = async (kitchenRouting?: Record<string, string>): Promise<string | null> => {
    const current = activeDraftFor(draftStore.getState().draft, sessionName, posProfile);
    if (!current || pendingRemoval.current || inFlight.current || queue.current.pending) return null;
    const review = current.unsent.find(line => line.trackingNeedsReview);
    if (review) {
      setError(`Review the stock selection for ${review.item_name} before placing the order.`);
      return null;
    }
    if (sessionName && (!session || session.name !== sessionName)) {
      setError("Wait for this visit to load before placing its next round.");
      return null;
    }
    if (!session && tableSelectionRequired(serviceType?.requires_table, current.table)) {
      setError("Choose a table for this order first.");
      return null;
    }
    const step = planSave(current)[0];
    if (step?.kind !== "create" || !step.params.items.length) return null;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const opened = openedVisit.current?.key === current.idempotency_key ? openedVisit.current.session : null;
      const payload = {
        items: step.params.items, idempotency_key: current.idempotency_key,
        order_note: step.params.order_note, pos_profile: posProfile,
        kitchen_routing: current.placement ? current.kitchen_routing : kitchenRouting ?? current.kitchen_routing,
      };
      const previous = current.placement && await recoverSessionRound(connection, {
        ...payload, session: current.opened_visit ?? current.restaurant_session, salesperson: current.placement.salesperson,
      });
      let visit = previous?.session;
      if (!visit) {
        const credentials = pin.credentials();
        if (current.placement && credentials.salesperson !== current.placement.salesperson)
          throw new Error("Verify the original salesperson to retry this order.");
        const frozen = { ...current, kitchen_routing: payload.kitchen_routing, placement: { salesperson: credentials.salesperson } };
        draftStore.setDraft(frozen);
        try {
          visit = session ?? opened ?? (current.opened_visit
            ? await getSession(connection, current.opened_visit)
            : await openSession(connection, {
                pos_profile: posProfile,
                idempotency_key: `session:${current.idempotency_key}`,
                service_type: current.service_type,
                ...(current.price_list ? {price_list:current.price_list} : {}),
                tables: current.table ? [current.table] : [],
                customer: effectiveHeader(current).customer,
                ...(profile.ask_walkin_kra_pin && current.can_scan_receipt_pin && current.receipt_kra_pin ? {receipt_kra_pin:current.receipt_kra_pin}:{}),
                guest_count: effectiveHeader(current).pax,
              }));
          if (!session) openedVisit.current = { key: current.idempotency_key, session: visit };
          draftStore.setDraft({ ...frozen, opened_visit: visit.name });
          await createSessionRound(connection, { ...payload, ...credentials, session: visit.name });
        } catch (failure) {
          // Only an explicit application refusal is known not to have committed.
          if (failure instanceof RestaurantApiError && failure.code && !failure.isConnection && !failure.cause)
            draftStore.setDraft({ ...frozen, placement: undefined, opened_visit: visit?.name ?? current.opened_visit });
          throw failure;
        }
      }
      draftStore.forget(current.restaurant_session ?? null);
      openedVisit.current = null;
      pin.completed();
      if (!session) handoff.current = visit.name;
      draftStore.setDraft(roundDraftFor(visit, posProfile, newId()));
      orderSignals.markOrdersChanged();
      return visit.name;
    } catch (caught) {
      pin.failed(caught);
      const code = restaurantErrorCode(caught);
      if (code && ROUTING_CODES.includes(code) && caught instanceof RestaurantApiError) {
        setRoutingIssue(parseKitchenRoutingIssue(caught.meta));
      }
      if (code && MENU_RELOAD_CODES.includes(code)) menu.reload();
      setError(restaurantErrorMessage(caught, "Could not place this order. You can retry safely."));
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  /** Apply the stations picked for unrouted items, then retry the edit that needed them. */
  const applyKitchenRouting = async (routing: Record<string, string>): Promise<string | null> => {
    setRoutingIssue(null);
    draftStore.updateDraft((current) => ({ ...current, kitchen_routing: { ...current.kitchen_routing, ...routing } }));
    const edit = pendingEdit.current;
    pendingEdit.current = null;
    // A cart edit asked for the stations: retry it. Otherwise placing the order did.
    if (edit) {
      await checkedEdit(edit).catch(() => undefined);
      return null;
    }
    return placeOrder(routing);
  };

  const menuItems = useMemo(() => new Map((menu.menu?.items ?? []).map(item => [item.item_code, item])), [menu.menu?.items]);
  const localSubtotal = draft ? draftSubtotal(draft, (code,uom) => {
    const item = menuItems.get(code);
    if (!item || !uom || uom === item.uom) return item?.rate;
    const option = item.uoms?.find(row => row.uom === uom);
    if (!option) return undefined;
    const baseFactor = item.conversion_factor || item.uoms?.find(row => row.uom === item.uom)?.conversion_factor || 1;
    return option.rate ?? (item.rate === undefined ? undefined : item.rate * option.conversion_factor / baseFactor);
  }).amount : 0;

  const pendingQuantities = new Map<string, number>();
  let pendingCount = 0;
  for (const add of pendingAdds.values()) {
    if (!draft || add.store !== draftStore || add.key !== draft.idempotency_key ||
      add.table !== draft.table || add.service !== draft.service_type) continue;
    pendingQuantities.set(add.item, (pendingQuantities.get(add.item) ?? 0) + 1);
    pendingCount++;
  }
  return {
    draft,
    header,
    session,
    serviceTypes,
    serviceType,
    needsTable,
    canSwitchPriceList,
    priceListOptions,
    priceList,
    selectPriceList,
    menu,
    quantities: itemQuantities(draft),
    pricedInvoice,
    localSubtotal,
    error: error ?? (stockChanged ? "Stock changed. Reduce the quantity in this round before placing the order." : null),
    setError,
    busy,
    placeOrder,
    checking,
    stockChanged,
    pendingQuantities,
    pendingCount,
    routingIssue,
    dismissRouting: () => {
      pendingEdit.current = null;
      setRoutingIssue(null);
    },
    addItem,
    setQty,
    duplicateLine,
    setUom,
    setTracking,
    setPricing,
    setNote,
    setOrderNote,
    setDraftCustomer,
    setDraftReceiptPin: (pin:string) => {
      const current=draftStore.getState().draft;
      if(!current || current!==draft || !current.can_scan_receipt_pin || current.placement || current.opened_visit)return false;
      draftStore.updateDraft(d=>({...d,receipt_kra_pin:pin}));
      return true;
    },
    setDraftGuests,
    removeLine,
    clearUnsent,
    discardAndContinue: (next: () => void) => requestRemoval(undefined, next),
    protectedOtherDraft,
    removalDescription: removal?.description,
    approveRemoval,
    cancelRemoval,
    chooseServiceType,
    chooseTable,
    clearTable,
    applyKitchenRouting,
    checkedEdit,
  };
}

export type SellController = ReturnType<typeof useSellController>;
