import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAppSession } from "@/features/auth/AppSessionProvider";
import { stockShortage } from "@/features/pos/stockAvailability";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import {
  PosBatchAllocation,
  PosCartData,
  PosCartItem,
  PosCatalogueItem,
  PosCheckoutResult,
  PosCheckoutPreview,
  PosPricingOverride,
  PosCartSource,
  PosHeldInvoice,
  PosRestoredInvoice,
  PosSerialAllocation,
  PosSaleCustomer,
  PosOrderType,
} from "@/features/pos/types";
import {
  FrappeClientError,
  getVunaMethod,
  postVunaMethod,
} from "@/services/frappeClient";
import { invalidateHeldInvoiceCache } from "@/services/posCacheInvalidation";
import { posCache, PosCacheScope } from "@/services/posCache";
import { type ConfirmedCartPreview, previewKey, toCartPayload } from "../cartPreview";
import { createCartLineId, getCartLineId } from "../cartLineIdentity";

const ACTIVE_CART_RESOURCE = "active-cart";
const ACTIVE_CART_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type PersistedCart = {
  customer: PosSaleCustomer | null;
  data: PosCartData;
  priceList?: string;
  sourceInvoice: PosCartSource | null;
};

function selectAvailableInitialUom(item: PosCatalogueItem): {
  item: PosCatalogueItem;
  notice?: string;
} {
  const requestedUom = item.uom || item.stock_uom;
  const requestedFactor = Number(item.conversion_factor || 1);
  const available = Number(item.actual_qty);
  if (
    item.is_stock_item === false ||
    Boolean(item.allow_negative_stock) ||
    !Number.isFinite(available) ||
    !item.stock_uom ||
    !requestedUom ||
    requestedUom === item.stock_uom ||
    requestedFactor <= 1 ||
    available >= requestedFactor ||
    available < 1
  ) {
    return { item };
  }

  const stockUomRate = item.uoms?.find(
    (row) => row.uom === item.stock_uom,
  )?.rate;
  const rate =
    stockUomRate == null
      ? Number(item.rate || 0) / requestedFactor
      : Number(stockUomRate);
  const priceListRate =
    item.uoms?.find((row) => row.uom === item.stock_uom)?.rate ?? rate;
  return {
    item: {
      ...item,
      conversion_factor: 1,
      price_list_rate: Number(priceListRate),
      rate,
      uom: item.stock_uom,
    },
    notice: `Only ${available} ${item.stock_uom} available; 1 ${requestedUom} requires ${requestedFactor} ${item.stock_uom}. Added as ${item.stock_uom}.`,
  };
}

function toCartItem(item: PosCatalogueItem): PosCartItem {
  const rate = Number(item.rate || 0);
  const priceListRate = Number(item.price_list_rate ?? rate);
  return {
    allow_negative_stock: Boolean(item.allow_negative_stock),
    available_qty: item.actual_qty ?? null,
    stock_uom: item.stock_uom,
    catalogue_price_list_rate: priceListRate,
    catalogue_rate: rate,
    conversion_factor: Number(item.conversion_factor || 1),
    is_stock_item: Boolean(item.is_stock_item),
    item_code: item.item_code,
    item_name: item.item_name,
    price_list_rate: priceListRate,
    qty: 1,
    rate,
    uom: item.uom || item.stock_uom,
    uoms: item.uoms,
  };
}

type UsePosCartArgs = {
  verificationKey?: string;
  newItemPosition?: string;
  customer: PosSaleCustomer | null;
  orderType?: PosOrderType;
  posProfile?: string;
  profileCompany?: string | null;
  profileWarehouse?: string | null;
  priceList?: string;
  /** Changes only when transaction-affecting POS configuration changes. */
  configurationRefreshKey?: string | number;
};

type CartResponse = Omit<PosCartData, "items"> & {
  items: (Omit<PosCartItem, "available_qty"> & {
    actual_qty?: number | null;
  })[];
};

type CartRefreshOptions = {
  background?: boolean;
  queuedEdit?: boolean;
  beforeEdit?: PosCartData;
};

function isStockRefusal(message: string) {
  return /insufficient (?:batch |reserved )?stock|out of stock|negative stock|only [\d.,]+ units? (?:are |is )?available/i.test(message);
}

type RestoredInvoiceResponse = CartResponse & {
  shipping_address_name?: string | null;
  customer_is_walkin?: boolean;
  tax_id?: string | null;
  customer?: string;
  customer_name?: string;
  doctype: string;
  name: string;
  selling_price_list?: string;
  checkout_field_values?: Record<string, string | number | boolean | null>;
};


function localCart(items: PosCartItem[]): PosCartData {
  const netTotal = items.reduce(
    (total, item) => total + item.qty * item.rate,
    0,
  );
  return {
    items: items.map(item => ({ ...item, amount: item.qty * item.rate })),
    taxes: [],
    totals: { grand_total: netTotal, net_total: netTotal },
  };
}

/**
 * Batch and serial selections describe an exact stock quantity. Any quantity
 * or UOM change invalidates that selection; leaving it attached makes the next
 * server preview reject an otherwise valid cart with a tracking mismatch.
 */
function clearTrackingAllocations(item: PosCartItem): PosCartItem {
  return {
    ...item,
    batch_allocations: undefined,
    serial_allocations: undefined,
  };
}

/** Restore catalogue pricing after removing a customer-specific price context. */
function restoreCataloguePricing(items: PosCartItem[]): PosCartItem[] {
  return items.map((item) => {
    if (item.pricing_override) return item;
    const rate = item.catalogue_rate ?? item.price_list_rate ?? item.rate;
    return {
      ...item,
      discount_amount: 0,
      discount_percentage: 0,
      price_list_rate:
        item.catalogue_price_list_rate ?? item.catalogue_rate ?? rate,
      pricing_rules: undefined,
      rate,
    };
  });
}

function cartFromResponse(
  data: CartResponse,
  previousItems: PosCartItem[],
): PosCartData {
  const unmatched = new Set(previousItems);
  const usedIds = new Set<string>();
  return {
    ...data,
    items: data.items.map((item) => {
      const candidates = [...unmatched].filter(row => row.item_code === item.item_code && Boolean(row.is_free_item) === Boolean(item.is_free_item));
      const previous = candidates.find(row => (row.uom || row.stock_uom) === (item.uom || item.stock_uom)) || candidates[0];
      if (previous) unmatched.delete(previous);
      let lineId = previous ? getCartLineId(previous) : item.item_code;
      if (usedIds.has(lineId)) lineId = createCartLineId(item.item_code);
      usedIds.add(lineId);
      return {
        ...item,
        cart_line_id: lineId,
        allow_negative_stock: Boolean(item.allow_negative_stock),
        available_qty: item.actual_qty ?? previous?.available_qty ?? null,
        is_stock_item: Boolean(item.is_stock_item),
        catalogue_price_list_rate:
          previous?.catalogue_price_list_rate ??
          previous?.price_list_rate ??
          Number(item.price_list_rate ?? item.rate ?? 0),
        catalogue_rate:
          previous?.catalogue_rate ??
          previous?.rate ??
          Number(item.price_list_rate ?? item.rate ?? 0),
        pricing_override: previous?.pricing_override,
        rate: Number(item.rate || 0),
      };
    }),
  };
}

/** Session-only cart state calculated by Frappe after each cart change. */
export function usePosCart({
  verificationKey,
  newItemPosition,
  customer,
  configurationRefreshKey = 0,
  orderType = "Invoice",
  posProfile,
  profileCompany,
  profileWarehouse,
  priceList,
}: UsePosCartArgs) {
  const { companyUrl, invalidateSession, sessionId } = useAppSession();
  const { connectionStatus } = useNetworkStatus();
  const isOffline = connectionStatus !== "online";
  const [data, setData] = useState<PosCartData>({
    items: [],
    taxes: [],
    totals: {},
  });
  const [error, setError] = useState<string | null>(null);
  const [hasPendingHold, setHasPendingHold] = useState(false);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [isHolding, setIsHolding] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isBackgroundRefreshing, setIsBackgroundRefreshing] = useState(false);
  const [sourceInvoice, setSourceInvoice] = useState<PosCartSource | null>(
    null,
  );
  const [restoredCustomer, setRestoredCustomer] =
    useState<PosSaleCustomer | null>(null);
  const [restoredPriceList, setRestoredPriceList] = useState<string>();
  const [cartCacheIsStale, setCartCacheIsStale] = useState(false);
  const [cartCacheLastUpdated, setCartCacheLastUpdated] = useState<number | null>(null);
  const requestNumber = useRef(0);
  const confirmed = useRef<ConfirmedCartPreview | null>(null);
  const editPreview = useRef<Promise<CartResponse> | null>(null);
  useEffect(() => () => {
    requestNumber.current++;
    editPreview.current = null;
  }, [companyUrl, sessionId, posProfile, profileCompany, profileWarehouse]);
  const attemptedItemsRef = useRef<PosCartItem[]>([]);
  const attemptedCustomerRef = useRef<PosSaleCustomer | null>(customer);
  const dataRef = useRef(data);
  const itemsRef = useRef(data.items);
  const customerRef = useRef(customer);
  const holdDraftRef = useRef<PosCheckoutResult | null>(null);
  const holdInFlightRef = useRef(false);
  const materializeDraftRef = useRef<Promise<PosCartSource | null> | null>(null);
  const sourceInvoiceRef = useRef<PosCartSource | null>(null);
  const lastRefreshErrorRef = useRef<string | null>(null);
  const customerKey = customer?.customer || "";
  const priceListRef = useRef(priceList);
  const priceListKey = priceList || "";
  const previousConfigurationRefreshKey = useRef(configurationRefreshKey);
  const previousOfflineState = useRef(isOffline);
  // Sales Orders must be previewed as Sales Orders. For invoices, leaving this
  // unset preserves the POS Settings-selected invoice doctype (Sales Invoice
  // or POS Invoice) on the server.
  const invoiceDoctype = orderType === "Order" ? "Sales Order" : undefined;
  // Legacy carts lack ERP company/warehouse identity and cannot safely be
  // restored after a POS Profile's operational scope changes.
  const cartCacheScope = useMemo<PosCacheScope | null>(
    () =>
      companyUrl && posProfile && sessionId && profileCompany && profileWarehouse
        ? {
            company: profileCompany,
            companyUrl,
            posProfile,
            userId: sessionId,
            warehouse: profileWarehouse,
          }
        : null,
    [companyUrl, posProfile, profileCompany, profileWarehouse, sessionId],
  );
  const hydrationStartedRef = useRef<string | null>(null);
  const hydratedScopeRef = useRef<string | null>(null);
  const [hydrationResolved, setHydrationResolved] = useState(0);
  // Reading a durable cart must not rewrite its fetchedAt/expiry metadata before
  // the server re-preview completes. Otherwise an offline, stale cart would be
  // made to look fresh merely by being restored into React state.
  const restoredCachePendingWriteRef = useRef(false);

  useEffect(() => {
    itemsRef.current = data.items;
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    customerRef.current = customer;
  }, [customer]);

  useEffect(() => {
    priceListRef.current = priceList;
  }, [priceList]);

  const refresh = useCallback(
    async (
      nextItems = itemsRef.current,
      cartCustomer = customerRef.current,
      cartPriceList = priceListRef.current,
      rollbackData?: PosCartData,
      options: CartRefreshOptions = {},
    ): Promise<PosCartData | null> => {
      const background = options.background === true;
      const request = ++requestNumber.current;
      confirmed.current = null;
      if (!nextItems.length) {
        const emptyCart = localCart([]);
        itemsRef.current = emptyCart.items;
        dataRef.current = emptyCart;
        setData(emptyCart);
        setError(null);
        setIsUpdating(false);
        setIsBackgroundRefreshing(false);
        lastRefreshErrorRef.current = null;
        return { items: [], taxes: [], totals: {} };
      }
      if (!cartCustomer) {
        const nextData = localCart(restoreCataloguePricing(nextItems));
        itemsRef.current = nextData.items;
        dataRef.current = nextData;
        setData(nextData);
        setError(null);
        lastRefreshErrorRef.current = null;
        setIsUpdating(false);
        setIsBackgroundRefreshing(false);
        return nextData;
      }
      if (!companyUrl || !sessionId || !posProfile) {
        setError(
          "Your POS session is not ready. Try again once the workspace has loaded.",
        );
        return null;
      }

      if (!holdDraftRef.current) setHoldError(null);
      attemptedItemsRef.current = nextItems;
      attemptedCustomerRef.current = cartCustomer;
      itemsRef.current = nextItems;
      setError(null);
      if (background) setIsBackgroundRefreshing(true);
      else setIsUpdating(true);
      try {
        if (options.queuedEdit && editPreview.current) {
          // All waiting taps share the same barrier. Only the latest snapshot
          // may start another preview after the current one settles.
          await editPreview.current.catch(() => undefined);
          if (request !== requestNumber.current) return dataRef.current;
        }
        const itemsPayload = JSON.stringify(toCartPayload(nextItems));
        const previewStartedAt = Date.now();
        const task = postVunaMethod<CartResponse & PosCheckoutPreview>(
          companyUrl,
          sessionId,
          "vunapos.api.sales.preview_invoice",
          {
            customer: cartCustomer?.customer || undefined,
            items: itemsPayload,
            ...(invoiceDoctype ? { invoice_doctype: invoiceDoctype } : {}),
            pos_profile: posProfile,
            price_list: cartPriceList,
          },
        );
        editPreview.current = task;
        let response: CartResponse & PosCheckoutPreview;
        try {
          response = await task;
        } finally {
          if (editPreview.current === task) editPreview.current = null;
        }
        const nextData = cartFromResponse(response, nextItems);
        if (request === requestNumber.current) {
          if (!invoiceDoctype && verificationKey && Number.isFinite(response.totals.grand_total)) {
            confirmed.current = {
              key: previewKey(companyUrl, sessionId, posProfile, verificationKey, cartCustomer.customer, cartPriceList, itemsPayload),
              confirmedAt: previewStartedAt,
              response,
            };
          }
          itemsRef.current = nextData.items;
          dataRef.current = nextData;
          setData(nextData);
          setCartCacheIsStale(false);
          setCartCacheLastUpdated(Date.now());
          lastRefreshErrorRef.current = null;
        }
        return nextData;
      } catch (requestError) {
        if (
          requestError instanceof FrappeClientError &&
          requestError.code === "session"
        ) {
          void invalidateSession();
        }
        if (request === requestNumber.current) {
          const message =
            requestError instanceof Error
              ? requestError.message
              : "Could not update the cart.";
          // Ordinary edits retain an explicitly unpriced draft on failures.
          // Stock refusals restore the preceding snapshot only if still latest.
          const rejectedEdit = options.beforeEdit && (isStockRefusal(message) ||
            (requestError instanceof FrappeClientError &&
              ["INSUFFICIENT_BATCH_STOCK", "INSUFFICIENT_STOCK_TO_RESERVE"].includes(requestError.domainCode ?? "")));
          const lastValidData = (rejectedEdit && options.beforeEdit) || rollbackData || dataRef.current;
          itemsRef.current = lastValidData.items;
          dataRef.current = lastValidData;
          attemptedItemsRef.current = lastValidData.items;
          attemptedCustomerRef.current = customerRef.current;
          setData(lastValidData);
          lastRefreshErrorRef.current = message;
          // A background repair must not turn a healthy active cart into a
          // blocking error. The next user mutation or explicit retry can
          // still surface the server failure normally.
          if (rejectedEdit) {
            setError(null);
            throw new Error(message);
          }
          if (!background || lastValidData.needsPricing) setError(message);
        }
        return null;
      } finally {
        if (request === requestNumber.current) {
          setIsBackgroundRefreshing(false);
          setIsUpdating(false);
        }
      }
    },
    [
      companyUrl,
      invalidateSession,
      invoiceDoctype,
      verificationKey,
      posProfile,
      sessionId,
    ],
  );

  useEffect(() => {
    if (!cartCacheScope) return;
    const scopeKey = JSON.stringify(cartCacheScope);
    if (hydrationStartedRef.current === scopeKey) return;
    hydrationStartedRef.current = scopeKey;
    const initialData = dataRef.current;
    const initialRequest = requestNumber.current;
    const initialCustomer = customerRef.current;
    const initialPriceList = priceListRef.current;
    const initialSource = sourceInvoiceRef.current;
    let cancelled = false;
    void posCache
      .read<PersistedCart>({
        resource: ACTIVE_CART_RESOURCE,
        scope: cartCacheScope,
      })
      .then((cached) => {
        if (cancelled) return;
        hydratedScopeRef.current = scopeKey;
        // The read began before a cashier edit or preview. Never restore that
        // older durable draft over the newer in-memory cart. Wake the normal
        // persistence effect so the edited cart replaces the old durable row.
        if (dataRef.current !== initialData ||
          requestNumber.current !== initialRequest ||
          customerRef.current !== initialCustomer ||
          priceListRef.current !== initialPriceList ||
          sourceInvoiceRef.current !== initialSource) {
          restoredCachePendingWriteRef.current = false;
          setHydrationResolved((value) => value + 1);
          return;
        }
        if (!cached?.data?.data?.items?.length ||
          Date.now() - cached.fetchedAt >= ACTIVE_CART_TTL_MS) {
          setCartCacheIsStale(false);
          setCartCacheLastUpdated(null);
          return;
        }
        restoredCachePendingWriteRef.current = true;
        setCartCacheIsStale(cached.isStale);
        setCartCacheLastUpdated(cached.fetchedAt);
        const draft = cached.data;
        itemsRef.current = draft.data.items;
        dataRef.current = draft.data;
        attemptedItemsRef.current = draft.data.items;
        attemptedCustomerRef.current = draft.customer;
        sourceInvoiceRef.current = draft.sourceInvoice;
        setData(draft.data);
        setSourceInvoice(draft.sourceInvoice);
        setRestoredCustomer(draft.customer);
        setRestoredPriceList(draft.priceList);
        if (!isOffline) {
          void refresh(draft.data.items, draft.customer, draft.priceList, undefined, {
            background: true,
          });
        }
      });
    return () => {
      cancelled = true;
      if (hydrationStartedRef.current === scopeKey &&
        hydratedScopeRef.current !== scopeKey) {
        hydrationStartedRef.current = null;
      }
    };
  }, [cartCacheScope, isOffline, refresh]);

  useEffect(() => {
    const recovered = previousOfflineState.current && !isOffline;
    previousOfflineState.current = isOffline;
    if (recovered && itemsRef.current.length) {
      void refresh(
        itemsRef.current,
        customerRef.current,
        priceListRef.current,
        undefined,
        { background: true },
      );
    }
  }, [isOffline, refresh]);

  useEffect(() => {
    if (
      !cartCacheScope ||
      hydratedScopeRef.current !== JSON.stringify(cartCacheScope)
    )
      return;
    if (restoredCachePendingWriteRef.current) {
      restoredCachePendingWriteRef.current = false;
      return;
    }
    if (!data.items.length) {
      void posCache.clearResource(cartCacheScope, ACTIVE_CART_RESOURCE);
      return;
    }
    const draft: PersistedCart = {
      customer: customerRef.current,
      data,
      priceList: priceListRef.current,
      sourceInvoice: sourceInvoiceRef.current,
    };
    void posCache.write(
      { resource: ACTIVE_CART_RESOURCE, scope: cartCacheScope },
      draft,
      ACTIVE_CART_TTL_MS,
    );
  }, [cartCacheScope, customerKey, data, hydrationResolved, priceListKey]);

  useEffect(() => {
    const configurationChanged =
      previousConfigurationRefreshKey.current !== configurationRefreshKey;
    previousConfigurationRefreshKey.current = configurationRefreshKey;
    if (itemsRef.current.length)
      void refresh(
        itemsRef.current,
        customerRef.current,
        priceListRef.current,
        undefined,
        { background: configurationChanged },
      );
  }, [configurationRefreshKey, customerKey, priceListKey, refresh]);

  function saveOfflineEdit(nextItems: PosCartItem[], cartCustomer = customerRef.current) {
    if (connectionStatus !== "offline" || !cartCustomer || !nextItems.length) return false;
    requestNumber.current++;
    const draft = { ...localCart(nextItems), needsPricing: true };
    dataRef.current = draft;
    itemsRef.current = draft.items;
    attemptedItemsRef.current = nextItems;
    attemptedCustomerRef.current = cartCustomer;
    setData(draft);
    setError(null);
    setIsUpdating(false);
    setIsBackgroundRefreshing(false);
    return true;
  }

  /**
   * Publish ordinary draft edits immediately. All edits share one preview
   * barrier; only the newest basket can publish authoritative totals.
   * The promise remains available for warnings, not for locking the cart UI.
   */
  async function editCart(
    nextItems: PosCartItem[],
    cartCustomer = customerRef.current,
    onLocalApplied?: () => void,
    throwStockRefusal = false,
  ): Promise<PosCartData | null> {
    confirmed.current = null;
    if (saveOfflineEdit(nextItems, cartCustomer)) {
      onLocalApplied?.();
      return dataRef.current;
    }
    const beforeEdit = dataRef.current;
    const optimistic = {
      ...localCart(nextItems),
      needsPricing: Boolean(cartCustomer && nextItems.length),
    };
    itemsRef.current = optimistic.items;
    dataRef.current = optimistic;
    setData(optimistic);
    setIsUpdating(false);
    onLocalApplied?.();
    try {
      return await refresh(nextItems, cartCustomer, priceListRef.current, optimistic, {
        background: true,
        queuedEdit: true,
        // Only quantity-changing actions can roll themselves back on stock
        // refusal. A later note/discount/tracking edit must not be discarded
        // because an earlier quantity in its basket was rejected.
        beforeEdit: throwStockRefusal ? beforeEdit : undefined,
      });
    } catch (error) {
      // A rejected latest edit restores its preceding draft. If that draft
      // was itself pending, validate it before allowing checkout.
      if (dataRef.current === beforeEdit && beforeEdit.needsPricing && beforeEdit.items.length) {
        void refresh(beforeEdit.items, cartCustomer, priceListRef.current, undefined, { background: true });
      }
      if (throwStockRefusal) throw error;
      setError(error instanceof Error ? error.message : "Could not validate the cart.");
      return null;
    }
  }

  async function add(
    item: PosCatalogueItem,
    cartCustomer = customerRef.current,
    onLocalAdded?: () => void,
  ): Promise<boolean | string> {
    const initialUom =
      orderType === "Order" ? { item } : selectAvailableInitialUom(item);
    const itemForCart = initialUom.item;
    const current = itemsRef.current;
    if (orderType !== "Order" && item.is_stock_item && !item.allow_negative_stock && !item.is_product_bundle) {
      const matching = current.filter(row => row.item_code === item.item_code && !row.is_free_item);
      const required = matching.reduce((qty, row) => qty + row.qty * (row.conversion_factor || 1),
        Number(itemForCart.conversion_factor || 1));
      const shortage = stockShortage(item.item_name, required, item.actual_qty ?? matching[0]?.available_qty, item.stock_uom);
      if (shortage) throw new Error(shortage);
    }
    const existing = current.find(
      (cartItem) =>
        cartItem.item_code === itemForCart.item_code &&
        !cartItem.is_free_item &&
        (cartItem.uom || cartItem.stock_uom) ===
          (itemForCart.uom || itemForCart.stock_uom) &&
        Number(cartItem.conversion_factor || 1) ===
          Number(itemForCart.conversion_factor || 1),
    );
    const nextItems = existing
      ? current.map((cartItem) =>
          cartItem === existing
            ? { ...clearTrackingAllocations(cartItem), qty: cartItem.qty + 1 }
            : cartItem,
        )
      : newItemPosition === "Bottom" ? [...current, toCartItem(itemForCart)] : [toCartItem(itemForCart), ...current];
    const nextData = await editCart(nextItems, cartCustomer, onLocalAdded, true);
    if (nextData !== null) return initialUom.notice || true;
    const message = lastRefreshErrorRef.current;
    if (message) throw new Error(`Cart retained. Pricing not confirmed: ${message}`);
    return false;
  }

  // Unlike the local reset after a completed checkout, an explicit cashier
  // clear must also delete a restored or materialized server draft.
  async function discardSale(managerPinToken?: string) {
    const draft = sourceInvoiceRef.current ?? holdDraftRef.current;
    if (draft) {
      if (!companyUrl || !sessionId || isOffline) throw Error("Reconnect before clearing this saved draft.");
      await postVunaMethod(companyUrl, sessionId, "vunapos.api.sales.clear_invoice", {
        invoice_doctype: draft.doctype, invoice_name: draft.name, manager_pin_token: managerPinToken,
      });
    }
    const cleared = clear();
    if (draft && companyUrl && sessionId && posProfile) {
      // Deletion has succeeded; cache refresh must not report it as failed.
      await invalidateHeldInvoiceCache({ companyUrl, posProfile, sessionId }).catch(() => undefined);
    }
    return cleared;
  }

  function clear() {
    confirmed.current = null;
    requestNumber.current += 1;
    editPreview.current = null;
    const emptyCart = { items: [], taxes: [], totals: {} };
    itemsRef.current = emptyCart.items;
    attemptedItemsRef.current = emptyCart.items;
    dataRef.current = emptyCart;
    holdDraftRef.current = null;
    sourceInvoiceRef.current = null;
    setData(emptyCart);
    setCartCacheIsStale(false);
    setCartCacheLastUpdated(null);
    setError(null);
    lastRefreshErrorRef.current = null;
    setHasPendingHold(false);
    setHoldError(null);
    setIsHolding(false);
    setIsBackgroundRefreshing(false);
    setIsUpdating(false);
    setSourceInvoice(null);
    return true;
  }

  /** Restores a held Frappe draft into the editable cart without losing its server identity. */
  async function restoreHeldInvoice(
    heldInvoice: PosHeldInvoice,
  ): Promise<PosRestoredInvoice> {
    if (!companyUrl || !sessionId || !posProfile) {
      throw new Error(
        "Your POS session is not ready. Try again once the workspace has loaded.",
      );
    }
    setError(null);
    requestNumber.current++;
    setIsUpdating(true);
    try {
      const restored = await postVunaMethod<RestoredInvoiceResponse>(
        companyUrl,
        sessionId,
        "vunapos.api.sales.restore_invoice",
        {
          invoice_doctype: heldInvoice.doctype,
          invoice_name: heldInvoice.name,
        },
      );
      const restoredItems = restored.items.map((item) => ({
        ...item,
        allow_negative_stock: Boolean(item.allow_negative_stock),
        available_qty: item.actual_qty ?? null,
        is_stock_item: Boolean(item.is_stock_item),
        rate: Number(item.rate || 0),
      }));
      const nextData = cartFromResponse(restored, restoredItems);
      const source = { doctype: restored.doctype, name: restored.name };
      itemsRef.current = nextData.items;
      dataRef.current = nextData;
      sourceInvoiceRef.current = source;
      setData(nextData);
      setSourceInvoice(source);
      await invalidateHeldInvoiceCache({ companyUrl, posProfile, sessionId });
      return {
        ...nextData,
        customer: restored.customer,
        customer_name: restored.customer_name,
        customer_is_walkin: restored.customer_is_walkin,
        tax_id: restored.tax_id,
        shipping_address_name: restored.shipping_address_name,
        selling_price_list: restored.selling_price_list,
        source,
      };
    } catch (requestError) {
      if (
        requestError instanceof FrappeClientError &&
        requestError.code === "session"
      ) {
        void invalidateSession();
      }
      throw requestError;
    } finally {
      setIsUpdating(false);
    }
  }

  /** Creates and immediately holds an online Frappe draft, retaining it for a safe retry if holding fails. */
  async function materializeDraft(
    requestedOrderType: PosOrderType = orderType,
  ): Promise<PosCartSource | null> {
    if (sourceInvoiceRef.current) return sourceInvoiceRef.current;
    if (materializeDraftRef.current) return materializeDraftRef.current;
    const cartItems = itemsRef.current;
    if (!cartItems.length || !companyUrl || !sessionId || !posProfile) {
      return null;
    }
    const cartRequestNumber = requestNumber.current;

    const promise = (async () => {
      try {
        const draft = await postVunaMethod<PosCheckoutResult>(
          companyUrl,
          sessionId,
          "vunapos.api.sales.create_invoice_from_cart",
          {
            customer: customerRef.current?.customer,
            items: JSON.stringify(toCartPayload(cartItems)),
            invoice_doctype:
              requestedOrderType === "Order" ? "Sales Order" : undefined,
            pos_profile: posProfile,
            price_list: priceListRef.current,
          },
        );
        if (cartRequestNumber !== requestNumber.current) return null;
        const source = { doctype: draft.doctype, name: draft.name };
        sourceInvoiceRef.current = source;
        setSourceInvoice(source);
        return source;
      } catch (requestError) {
        if (
          requestError instanceof FrappeClientError &&
          requestError.code === "session"
        ) {
          void invalidateSession();
        }
        throw requestError;
      } finally {
        materializeDraftRef.current = null;
      }
    })();
    materializeDraftRef.current = promise;
    return promise;
  }

  async function hold(): Promise<PosCheckoutResult | null> {
    if (holdInFlightRef.current) return null;
    const cartItems = itemsRef.current;
    if (!cartItems.length) {
      setHoldError("Add an item before holding this cart.");
      return null;
    }
    if (!companyUrl || !sessionId || !posProfile) {
      setHoldError(
        "Your POS session is not ready. Try again once the workspace has loaded.",
      );
      return null;
    }

    holdInFlightRef.current = true;
    setHoldError(null);
    setIsHolding(true);
    try {
      let draft = holdDraftRef.current;
      if (!draft) {
        const source = sourceInvoiceRef.current;
        draft = source
          ? await postVunaMethod<PosCheckoutResult>(
              companyUrl,
              sessionId,
              "vunapos.api.sales.update_invoice_from_cart",
              {
                customer: customerRef.current?.customer,
                invoice_doctype: source.doctype,
                invoice_name: source.name,
                items: JSON.stringify(toCartPayload(cartItems)),
                price_list: priceListRef.current,
              },
            )
          : await postVunaMethod<PosCheckoutResult>(
              companyUrl,
              sessionId,
              "vunapos.api.sales.create_invoice_from_cart",
              {
                customer: customerRef.current?.customer,
                items: JSON.stringify(toCartPayload(cartItems)),
                ...(invoiceDoctype ? { invoice_doctype: invoiceDoctype } : {}),
                pos_profile: posProfile,
                price_list: priceListRef.current,
              },
            );
        holdDraftRef.current = draft;
        setHasPendingHold(true);
      }

      const heldInvoice = await postVunaMethod<PosCheckoutResult>(
        companyUrl,
        sessionId,
        "vunapos.api.sales.hold_invoice",
        {
          invoice_doctype: draft.doctype,
          invoice_name: draft.name,
        },
      );
      await invalidateHeldInvoiceCache({ companyUrl, posProfile, sessionId });
      clear();
      return heldInvoice;
    } catch (requestError) {
      if (
        requestError instanceof FrappeClientError &&
        requestError.code === "session"
      ) {
        void invalidateSession();
      }
      setHoldError(
        requestError instanceof Error
          ? requestError.message
          : "Could not hold this cart.",
      );
      return null;
    } finally {
      holdInFlightRef.current = false;
      setIsHolding(false);
    }
  }

  async function duplicateItem(lineId: string): Promise<string | undefined> {
    const source = itemsRef.current.find(item => getCartLineId(item) === lineId);
    if (!source || source.is_free_item) return "This line cannot be duplicated.";
    const rate = Number(source.price_list_rate ?? source.catalogue_rate ?? source.rate);
    const duplicate: PosCartItem = {
      ...clearTrackingAllocations(source),
      cart_line_id: createCartLineId(source.item_code), qty: 1, rate, amount: rate,
      discount_amount: 0, discount_percentage: 0, pricing_override: undefined,
      pricing_override_audit: null, pricing_override_by: null, pricing_rules: null, item_note: null,
    };
    const nextItems = newItemPosition === "Bottom" ? [...itemsRef.current, duplicate] : [duplicate, ...itemsRef.current];
    if (orderType !== "Order" && source.is_stock_item && !source.allow_negative_stock && !source.is_product_bundle) {
      const required = nextItems.filter(item => item.item_code === source.item_code && !item.is_free_item)
        .reduce((total, item) => total + item.qty * (item.conversion_factor || 1), 0);
      const shortage = stockShortage(source.item_name, required, source.available_qty, source.stock_uom);
      if (shortage) return shortage;
    }
    try {
      const result = await editCart(nextItems, customerRef.current, undefined, true);
      if (!result) return lastRefreshErrorRef.current || "Unable to duplicate this line.";
    } catch (error) {
      return error instanceof Error ? error.message : "Unable to duplicate this line.";
    }
  }

  async function remove(itemCode: string) {
    const nextItems = itemsRef.current.filter((item) => getCartLineId(item) !== itemCode);
    return (await editCart(nextItems)) !== null;
  }

  async function updateQuantity(itemCode: string, quantity: number) {
    if (!Number.isFinite(quantity)) return;
    const row = itemsRef.current.find(item => getCartLineId(item) === itemCode);
    if (!row || quantity === row.qty) return;
    const nextItems = itemsRef.current.flatMap((item) => {
      if (getCartLineId(item) !== itemCode) return [item];
      if (quantity <= 0) return [];
      return [
        quantity === item.qty
          ? item
          : { ...clearTrackingAllocations(item), qty: quantity },
      ];
    });
    if (quantity > 0 && orderType !== "Order" && row.is_stock_item && !row.allow_negative_stock && !row.is_product_bundle) {
      const required = nextItems.filter(item => item.item_code === row.item_code && !item.is_free_item)
        .reduce((total, item) => total + item.qty * (item.conversion_factor || 1), 0);
      const shortage = stockShortage(row.item_name, required, row.available_qty, row.stock_uom);
      if (shortage) return shortage;
    }
    try {
      await editCart(nextItems, customerRef.current, undefined, true);
    } catch (stockError) {
      return stockError instanceof Error ? stockError.message : "Could not update quantity.";
    }
  }

  /** Stores a concise packing, handling, or cashier note with its cart item. */
  async function updateItemNote(itemCode: string, note: string) {
    const cleanNote = note.trim();
    if (cleanNote.length > 500) {
      setError("Item notes cannot exceed 500 characters.");
      return null;
    }
    return editCart(
      itemsRef.current.map((item) =>
        getCartLineId(item) === itemCode
          ? { ...item, item_note: cleanNote || null }
          : item,
      ),
    );
  }

  /** Shows a pending batch split locally; Frappe must validate it before checkout. */
  async function updateBatchAllocations(
    itemCode: string,
    allocations: PosBatchAllocation[],
  ) {
    return editCart(
      itemsRef.current.map((item) =>
        getCartLineId(item) === itemCode
          ? { ...item, batch_allocations: allocations }
          : item,
      ),
    );
  }

  /** Shows pending serial selections locally, retaining live warehouse validation. */
  async function updateSerialAllocations(
    itemCode: string,
    allocations: PosSerialAllocation[],
  ) {
    return editCart(
      itemsRef.current.map((item) =>
        getCartLineId(item) === itemCode
          ? { ...item, serial_allocations: allocations }
          : item,
      ),
    );
  }

  /** Applies a permitted manual rate or discount before Frappe validates and audits it. */
  async function updatePricing(
    itemCode: string,
    pricingOverride?: PosPricingOverride,
  ) {
    if (
      pricingOverride &&
      (!Number.isFinite(pricingOverride.value) ||
        pricingOverride.value < 0 ||
        (pricingOverride.type === "discount_percentage" &&
          pricingOverride.value > 100))
    ) {
      setError("Enter a valid non-negative pricing value.");
      return null;
    }
    return editCart(
      itemsRef.current.map((item) => {
        if (getCartLineId(item) !== itemCode) return item;
        const priceListRate = item.price_list_rate ?? item.rate;
        if (!pricingOverride) {
          return {
            ...item,
            discount_amount: 0,
            discount_percentage: 0,
            pricing_override: undefined,
            rate: priceListRate,
          };
        }
        if (pricingOverride.type === "rate") {
          return {
            ...item,
            discount_amount: 0,
            discount_percentage: 0,
            pricing_override: pricingOverride,
            rate: pricingOverride.value,
          };
        }
        const discountAmount =
          pricingOverride.type === "discount_percentage"
            ? (priceListRate * pricingOverride.value) / 100
            : pricingOverride.value;
        return {
          ...item,
          discount_amount: discountAmount,
          discount_percentage:
            pricingOverride.type === "discount_percentage"
              ? pricingOverride.value
              : priceListRate
                ? (discountAmount / priceListRate) * 100
                : 0,
          pricing_override: pricingOverride,
          rate: Math.max(priceListRate - discountAmount, 0),
        };
      }),
    );
  }

  /** Estimates known Item UOMs locally; Frappe confirms rates, tax and stock quantities. */
  async function updateUom(itemCode: string, uom: string) {
    if (!uom) return;
    const row = itemsRef.current.find(item => getCartLineId(item) === itemCode);
    if (!row || row.uom === uom) return;
    const unit = row.uoms?.find(unit => unit.uom === uom);
    if (unit && unit.conversion_factor > 0) {
      const rate = unit.rate ?? (row.catalogue_rate ?? row.rate) * unit.conversion_factor / (row.conversion_factor || 1);
      const nextItems = itemsRef.current.map(item => item !== row ? item : {
        ...clearTrackingAllocations(item), uom, conversion_factor: unit.conversion_factor,
        rate, catalogue_rate: rate, price_list_rate: rate, catalogue_price_list_rate: rate,
        discount_amount: 0, discount_percentage: 0, pricing_override: undefined, pricing_rules: undefined,
      });
      if (orderType !== "Order" && row.is_stock_item && !row.allow_negative_stock && !row.is_product_bundle) {
        const required = nextItems.filter(item => item.item_code === row.item_code && !item.is_free_item)
          .reduce((total, item) => total + item.qty * (item.conversion_factor || 1), 0);
        const shortage = stockShortage(row.item_name, required, row.available_qty, row.stock_uom);
        if (shortage) return shortage;
      }
      try {
        await editCart(nextItems, customerRef.current, undefined, true);
      } catch (error) {
        return error instanceof Error ? error.message : "Unable to change selling unit.";
      }
      return;
    }
    // Without a known conversion factor, do not invent a local stock quantity.
    if (connectionStatus === "offline") {
      setError("Reconnect to check this selling unit.");
      return;
    }
    await refresh(
      itemsRef.current.map((item) =>
        getCartLineId(item) === itemCode
          ? {
              ...clearTrackingAllocations(item),
              pricing_override: undefined,
              uom,
            }
          : item,
      ),
    );
  }

  /** Adds, updates, or removes the profile-configured delivery line through Frappe. */
  async function applyDeliveryCharge(
    itemCode: string,
    amount?: number,
  ): Promise<PosCartData | null> {
    if (amount === undefined || amount <= 0) {
      return refresh(
        itemsRef.current.filter((item) => item.item_code !== itemCode),
      );
    }
    if (!Number.isFinite(amount)) return null;

    const existing = itemsRef.current.find(
      (item) => item.item_code === itemCode,
    );
    if (existing) {
      return refresh(
        itemsRef.current.map((item) =>
          item.item_code === itemCode
            ? {
                ...item,
                pricing_override: { type: "rate", value: amount },
                qty: 1,
                rate: amount,
              }
            : item,
        ),
      );
    }
    if (!companyUrl || !sessionId || !posProfile) {
      setError(
        "Your POS session is not ready. Try again once the workspace has loaded.",
      );
      return null;
    }

    setError(null);
    setIsUpdating(true);
    try {
      const deliveryItem = await getVunaMethod<PosCatalogueItem>(
        companyUrl,
        sessionId,
        "vunapos.api.item.get_item_details",
        {
          customer: customerRef.current?.customer,
          item_code: itemCode,
          pos_profile: posProfile,
        },
      );
      return refresh([
        ...itemsRef.current,
        {
          ...toCartItem(deliveryItem),
          pricing_override: { type: "rate", value: amount },
          rate: amount,
        },
      ]);
    } catch (requestError) {
      if (
        requestError instanceof FrappeClientError &&
        requestError.code === "session"
      ) {
        void invalidateSession();
      }
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not update the delivery charge.",
      );
      setIsUpdating(false);
      return null;
    }
  }

  async function retry() {
    await refresh(attemptedItemsRef.current, attemptedCustomerRef.current);
  }

  const itemCount = useMemo(
    () => data.items.reduce((total, item) => total + item.qty, 0),
    [data.items],
  );
  const subtotal =
    data.totals.net_total ??
    data.items.reduce((total, item) => total + item.qty * item.rate, 0);
  const requiresCustomer = Boolean(data.items.length && !customer);

  return {
    add,
    duplicateItem,
    applyDeliveryCharge,
    clear,
    discardSale,
    error,
    hasPendingHold,
    hold,
    materializeDraft,
    holdError,
    itemCount,
    isHolding,
    isBackgroundRefreshing,
    isUpdating,
    needsPricing: Boolean(data.needsPricing),
    confirmedPreview: !data.needsPricing && !error && !isUpdating && !isBackgroundRefreshing && !isOffline && !sourceInvoice
      ? confirmed.current : null,
    items: data.items,
    refresh,
    restoredCustomer,
    restoredPriceList,
    sellingPriceList: data.selling_price_list || undefined,
    remove,
    restoreHeldInvoice,
    requiresCustomer,
    cartCacheIsStale,
    cartCacheLastUpdated,
    retry,
    subtotal,
    sourceInvoice,
    taxes: data.taxes,
    totals: data.totals,
    updateBatchAllocations,
    updateItemNote,
    updatePricing,
    updateQuantity,
    updateSerialAllocations,
    updateUom,
  };
}
