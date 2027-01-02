import { MaterialCommunityIcons } from "@expo/vector-icons";
import { pendingBill } from "@/features/restaurant/logic/pendingBill";
import { useCheckoutReceipt } from "@/features/pos/hooks/useCheckoutReceipt";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PosSellingWorkspace } from "@/features/pos/components/PosSellingWorkspace";
import { PosItemSearch } from "@/features/pos/components/PosItemSearch";
import { useCatalogueSearchKeyboard } from "@/features/pos/hooks/useCatalogueSearchKeyboard";
import { PosBarcodeScannerModal } from "@/features/pos/components/PosBarcodeScannerModal";
import { receiptPin } from "@/features/pos/receiptPin";
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Button, IconButton, ProgressBar, Text } from "react-native-paper";

import { useToast } from "@/components/feedback/ToastProvider";
import { getMenu, getSession, getTemplateVariants, searchCustomers } from "@/features/restaurant/api/restaurantApi";
import { PosPriceListPickerSheet } from "@/features/pos/components/PosPriceListPickerSheet";
import { restaurantErrorMessage } from "@/features/restaurant/api/restaurantClient";
import { BillSheet } from "@/features/restaurant/components/BillSheet";
import { useRestaurantHeaderMode } from "@/features/restaurant/components/RestaurantHeaderMode";
import { CustomerPickerSheet } from "@/features/restaurant/components/CustomerPickerSheet";
import { KitchenTicketSheet } from "@/features/restaurant/components/KitchenTicketSheet";
import { KitchenRoutingSheet } from "@/features/restaurant/components/KitchenRoutingSheet";
import { MenuItemCard } from "@/features/restaurant/components/MenuItemCard";
import { ManagerPinSheet } from "@/features/restaurant/components/ManagerPinSheet";
import { ModifierPickerSheet } from "@/features/restaurant/components/ModifierPickerSheet";
import { OrderSheet } from "@/features/restaurant/components/OrderSheet";
import { RestaurantPlaceholder } from "@/features/restaurant/components/RestaurantPlaceholder";
import { RoundsSheet } from "@/features/restaurant/components/RoundsSheet";
import { PlacedCancellationSheet } from "@/features/restaurant/components/PlacedCancellationSheet";
import { cancellationJournal } from "@/features/restaurant/state/cancellationJournal";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { TablePicker } from "@/features/restaurant/components/TablePicker";
import { VariantPickerSheet } from "@/features/restaurant/components/VariantPickerSheet";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { formatMoney, itemImageUrl } from "@/features/restaurant/format";
import { usePolledResource } from "@/features/restaurant/hooks/usePolledResource";
import { searchCatalogue } from "@/features/pos/catalogueSearch";
import { useSellController } from "@/features/restaurant/hooks/useSellController";
import { useReceipt } from "@/features/restaurant/hooks/useReceipt";
import { useVisitActions } from "@/features/restaurant/hooks/useVisitActions";
import { restaurantCustomerControls } from "@/features/restaurant/logic/customerControls";
import { unsentCount } from "@/features/restaurant/logic/orderDraft";
import { selectVisitTable } from "@/features/restaurant/logic/tableTransfer";
import { draftStore } from "@/features/restaurant/state/draftStore";
import type {
  MenuItemDTO,
  ModifierGroupDTO,
  SessionSettlementDTO,
  RestaurantTableDTO,
  TableStatusDTO,
  TemplateVariantDTO,
} from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

/** Long enough for an iOS modal or tab transition to finish before presenting another. */
const MODAL_SETTLE_MS = 400;

/**
 * Sell: choose the service type (and a table when it needs one), add items from
 * the menu for that context, and place the round. With `?session=` it takes the
 * next round for an open visit.
 */
export function RestaurantSellScreen() {
  const { palette } = useAppearance();
  const toast = useToast();
  const restaurant = useRestaurant();
  const printCheckoutReceipt = useCheckoutReceipt(restaurant.posProfile, restaurant.profile.print_format);
  const params = useLocalSearchParams<{ session?: string; view?: string }>();
  const sessionName = typeof params.session === "string" && params.session ? params.session : null;
  const sessionFetcher = useCallback(
    () => getSession(restaurant.connection, sessionName ?? ""),
    [restaurant.connection, sessionName],
  );
  const sessionResult = usePolledResource(sessionName ? `session:${sessionName}` : null, sessionFetcher);
  const session = sessionResult.data?.name === sessionName ? sessionResult.data : null;
  const sell = useSellController({ sessionName, session });
  const visit = useVisitActions(session, sessionResult.refresh);
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const { searchInputRef, dismissAfterAdd } = useCatalogueSearchKeyboard();
  const [scanPin,setScanPin]=useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [priceListsOpen, setPriceListsOpen] = useState(false);
  const [pickingTable, setPickingTable] = useState(false);
  const [variantsFor, setVariantsFor] = useState<{
    item: MenuItemDTO;
    variants: TemplateVariantDTO[];
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [customizing, setCustomizing] = useState<{ item: MenuItemDTO; groups: ModifierGroupDTO[] } | null>(null);
  const variantRequest = useRef(0);
  const [tableAction, setTableAction] = useState<{ kind: "join" | "transfer"; selection: string[]; version?: string } | null>(null);
  const pickerVersion = useRef<string | undefined>(undefined);
  const [cancelOrder, setCancelOrder] = useState<string | null>(null);
  const [waiterOpen, setWaiterOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const [billOpen, setBillOpen] = useState(false);
  const [settled, setSettled] = useState<SessionSettlementDTO | null>(null);
  const pending = settled && pendingBill(settled.invoice);
  const receipt = useReceipt();

  // Existing visits open on their placed rounds; entering the catalogue is explicit.
  const viewingOrders = Boolean(sessionName && params.view !== "menu");
  useFocusEffect(useCallback(() => {
    if (!viewingOrders) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      router.navigate("/(restaurant)/orders");
      return true;
    });
    return () => subscription.remove();
  }, [viewingOrders]));
  const { draft, menu, serviceType, setError } = sell;
  const [searchTerm,setSearchTerm] = useState("");
  useEffect(()=>{
    const timer=setTimeout(()=>setSearchTerm(query.trim()),300);
    return ()=>clearTimeout(timer);
  },[query]);
  const lookup = usePolledResource(
    draft && !sell.needsTable && !menu.isStale && searchTerm.length >= 3 && searchTerm === query.trim() && !receiptPin(searchTerm)
      ? JSON.stringify(["menu-search",restaurant.posProfile,draft.service_type,draft.table,session?.customer ?? sell.header?.customer,sell.priceList,searchTerm]) : null,
    ()=>getMenu(restaurant.connection,{pos_profile:restaurant.posProfile,service_type:draft?.service_type,table:draft?.table,
      customer:session?.customer ?? sell.header?.customer,price_list:sell.priceList,query:searchTerm}), {intervalMs:0});
  const canScanPin=restaurant.profile.ask_walkin_kra_pin && (session ? session.status==="Open" && session.customer_is_walkin : draft?.can_scan_receipt_pin && !draft.placement && !draft.opened_visit);
  async function acceptScan(raw:string):Promise<string|null>{
    const pin=receiptPin(raw);
    if(!canScanPin || !pin)return "Scan a plain KRA PIN: a letter, nine digits and a final letter.";
    if(session){
      try {
        const matches=await searchCustomers(restaurant.connection,{pos_profile:restaurant.posProfile,query:session.customer});
        const customer=matches.find(c=>c.customer===session.customer);
        if(!customer?.is_walkin || customer.tax_id?.trim())return "This customer does not need a receipt PIN.";
        if(!await visit.setReceiptPin(pin))return "Could not update the visit. Refresh and try again.";
      }catch{return "Could not verify this visit. Reconnect and try again."}
    }else if(draft){
      if(!sell.setDraftReceiptPin(pin))return "The order changed. Review it and scan again.";
    }else return "Select a walk-in customer first.";
    setQuery("");toast.success("KRA PIN added to this visit.");return null;
  }
  const readOnly = Boolean(session && session.status !== "Open");
  useRestaurantHeaderMode(draft && !viewingOrders ? {
    label: "Service mode", value: serviceType?.name || "",
    options: sell.serviceTypes.map(row => ({ value: row.name, label: row.service_type_name })),
    disabled: Boolean(session) || sell.busy || sell.checking,
    onChange: key => {
      const next = sell.serviceTypes.find(row => row.name === key);
      if (!next || session || sell.busy || sell.checking) return;
      sell.chooseServiceType(next); setCategory(""); setPickingTable(Boolean(next.requires_table));
    },
  } : null);
  const precision = restaurant.currencyPrecision;
  const currency = session?.currency || restaurant.currency;

  useEffect(() => {
    if (!sell.error) return;
    toast.error(sell.error);
    setError(null);
  }, [sell.error, setError, toast]);

  const visitError = visit.error;
  const clearVisitError = visit.clearError;
  useEffect(() => {
    if (!visitError) return;
    toast.error(visitError);
    clearVisitError();
  }, [clearVisitError, toast, visitError]);

  function openSession(name: string) {
    const leave = () => {
      setPickingTable(false);
      router.setParams({ session: name });
    };
    if (draft?.unsent.length) {
      Alert.alert("Discard unsent items?", "The items you have not placed will be removed.", [
        { style: "cancel", text: "Keep" },
        { onPress: () => sell.discardAndContinue(leave), style: "destructive", text: "Discard" },
      ]);
    } else leave();
  }

  function startNewSale() {
    sell.discardAndContinue(() => {
      setPickingTable(false);
      router.setParams({ session: "" });
    });
  }

  function pickTable(table: RestaurantTableDTO, row: TableStatusDTO | undefined) {
    const visitRow = row?.session;
    if (visitRow?.status === "Settled") {
      toast.info(`Table ${table.table_label} has a paid kiosk order. Clear it when the guests leave.`);
      return;
    }
    if (visitRow) {
      if (visitRow.name === sessionName) {
        if (tableAction?.kind === "join") {
          setTableAction({ ...tableAction, selection: selectVisitTable(tableAction.selection, table.name, "join") });
        }
        return;
      }
      if (session) {
        toast.warning(`Table ${table.table_label} belongs to another visit. Choose a free table.`);
        return;
      }
      openSession(visitRow.name);
      return;
    }
    if (row?.orders.length) {
      toast.warning(`Table ${table.table_label} has an older order. Open it from the web POS.`);
      return;
    }
    if (session) {
      if (tableAction) {
        setTableAction({ ...tableAction, selection: selectVisitTable(tableAction.selection, table.name, tableAction.kind) });
      }
      return;
    }
    void sell
      .chooseTable(table)
      .then(() => setPickingTable(false))
      .catch(() => undefined);
  }

  const activeTables = session?.tables.filter((row) => !row.released_at).map((row) => row.table) ?? [];

  function startTableAction(kind: "join" | "transfer") {
    setTableAction({ kind, selection: kind === "join" ? activeTables : [], version: session?.modified });
  }

  async function saveTables() {
    if (!tableAction?.selection.length) return;
    const saved = await visit.setTables(tableAction.selection, tableAction.version);
    if (saved) {
      toast.success(tableAction.kind === "transfer" ? "Visit moved." : "Tables updated.");
    }
    setTableAction(null);
  }

  function changeGuests(delta: number) {
    if (session) {
      void visit.setGuests((session.guest_count || 0) + delta);
    } else if (draft) {
      sell.setDraftGuests(Math.max(0, (sell.header?.pax ?? 0) + delta));
    }
  }

  function cancelVisit() {
    Alert.alert("Cancel this visit?", "It has no orders. Its tables are released.", [
      { style: "cancel", text: "Keep" },
      {
        onPress: () => {
          void visit.cancelEmpty().then((done) => {
            if (!done) return;
            toast.info("Visit cancelled.");
            startNewSale();
          });
        },
        style: "destructive",
        text: "Cancel visit",
      },
    ]);
  }

  async function place(routing?: Record<string, string>) {
    const name = routing ? await sell.applyKitchenRouting(routing) : await sell.placeOrder();
    if (!name) return;
    setSheetOpen(false);
    toast.success("Order sent to the kitchen.");
    router.setParams({ session: name, view: "orders" });
    if (name === sessionName) void sessionResult.refresh();
  }

  const matchedItems = useMemo(() => {
    const local = searchCatalogue(menu.menu?.items ?? [], query);
    const found = new Map(local.map(item => [item.item_code, item]));
    if (!lookup.data?.items?.length && found.size === local.length) return local;
    for (const item of lookup.data?.items ?? []) found.set(item.item_code, item);
    return searchCatalogue([...found.values()], query, true);
  }, [menu.menu?.items, lookup.data?.items, query]);
  const items = useMemo(() => category ? matchedItems.filter(item => item.menu_category === category) : matchedItems,
    [category, matchedItems]);

  if (!restaurant.settings.service_types.length) {
    return (
      <RestaurantPlaceholder
        description="Add a service type to this restaurant before taking orders."
        icon="silverware-fork-knife"
        title="No service types configured"
      />
    );
  }
  if (sell.protectedOtherDraft) {
    const previous = sell.protectedOtherDraft.restaurant_session ?? "";
    return <RestaurantPlaceholder icon="cart-outline" title="Your cart has unplaced items"
      description="Place or clear those items before switching visits.">
      <Button mode="contained" onPress={() => router.setParams({ session: previous, view: "menu" })}>Return to cart</Button>
    </RestaurantPlaceholder>;
  }
  if (sessionName && !session) {
    return sessionResult.error ? (
      <RestaurantPlaceholder description={sessionResult.error} icon="alert-circle-outline" title="Visit unavailable">
        <Button mode="contained" onPress={() => void sessionResult.refresh()}>
          Try again
        </Button>
        <Button onPress={startNewSale}>New sale</Button>
      </RestaurantPlaceholder>
    ) : (
      <RestaurantPlaceholder icon="silverware-fork-knife" title="Loading visit" />
    );
  }
  if (!draft) return <RestaurantPlaceholder icon="silverware-fork-knife" title="Preparing the selling screen" />;

  const tableLabel = session
    ? session.tables
        .filter((row) => !row.released_at)
        .map((row) => row.table_label)
        .join(" + ")
    : draft.table_label;
  const showTablePicker = sell.needsTable || pickingTable || Boolean(tableAction);
  const guests = session ? session.guest_count || 0 : sell.header?.pax ?? 0;
  const customerControls = restaurantCustomerControls({
    allowCreation: false,
    roundCount: session?.rounds.length ?? 0,
    readOnly: readOnly || visit.busy,
  });
  // Pending taps are acknowledged on the dish, not counted as accepted stock.
  const count = unsentCount(draft);

  function modifierGroupsFor(item: MenuItemDTO) {
    const groups = lookup.data?.modifier_groups ?? menu.menu?.modifier_groups;
    return groups?.[item.item_code] ?? (item.variant_of ? groups?.[item.variant_of] : undefined) ?? [];
  }

  /** Templates open their variants; items with modifier groups open the picker; others are added. */
  function tapItem(item: MenuItemDTO) {
    if (item.has_variants) {
      void loadVariants(item);
      return;
    }
    const groups = modifierGroupsFor(item);
    if (groups.length) {
      setCustomizing({ item, groups });
      return;
    }
    void sell.addItem(item, undefined, dismissAfterAdd());
  }

  async function loadVariants(item: MenuItemDTO) {
    const request = ++variantRequest.current;
    setVariantsFor({ item, variants: [], loading: true, error: null });
    try {
      const response = await getTemplateVariants(restaurant.connection, {
        template_item_code: item.item_code,
        pos_profile: restaurant.posProfile,
        customer: session?.customer ?? sell.header?.customer,
        price_list: sell.priceList || serviceType?.price_list,
      });
      if (request !== variantRequest.current) return;
      const allowed = menu.menu?.available_item_codes;
      setVariantsFor({
        item,
        variants: response.variants.filter((row) => !allowed || allowed.includes(row.item_code)),
        loading: false,
        error: null,
      });
    } catch (caught) {
      if (request === variantRequest.current) {
        setVariantsFor({ item, variants: [], loading: false, error: restaurantErrorMessage(caught, "Could not load the options.") });
      }
    }
  }

  const guestIdentity = (serviceType?.requires_table && <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 4, paddingHorizontal: spacing.md }}>
          <View style={{ flex: 1, minWidth: 100 }}>
            <Text numberOfLines={2} style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>{session?.customer_name || sell.header?.customer_name || "Customer"}</Text>
            {session && <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>Waiter: {session.waiter_name || session.waiter}</Text>}
          </View>
          <View style={styles.guests}>
            <Text style={{ color: palette.onSurfaceMuted, fontSize: 12 }}>Guests</Text>
            <IconButton accessibilityLabel="One guest fewer" disabled={readOnly || visit.busy || guests <= 0} icon="minus" onPress={() => changeGuests(-1)} size={16} style={{ width: 44, height: 44, margin: 0 }} />
            <Text accessibilityLabel={`${guests} guests`} style={{ color: palette.onSurface, fontVariant: ["tabular-nums"] }}>{guests}</Text>
            <IconButton accessibilityLabel="One more guest" disabled={readOnly || visit.busy} icon="plus" onPress={() => changeGuests(1)} size={16} style={{ width: 44, height: 44, margin: 0 }} />
          </View>
        </View>);

  const cartContext = (
    <View style={{ gap: spacing.xs }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose customer"
            disabled={customerControls.disabled}
            onPress={() => { pickerVersion.current = session?.modified; setCustomerOpen(true); }}
            style={[styles.tableChip, styles.customerChip, { borderColor: palette.border, borderRadius: 8, minHeight: 48 }]}
          >
            <MaterialCommunityIcons color={palette.onSurface} name="account-outline" size={16} />
            <Text numberOfLines={1} style={[styles.contextText, styles.shrink, { color: palette.onSurface }]}>
              {session?.customer_name ?? sell.header?.customer_name ?? "Customer"}
            </Text>
          </Pressable>
      {customerOpen ? (
        <CustomerPickerSheet
          onClose={() => setCustomerOpen(false)}
          onPick={(customer) => {
            setCustomerOpen(false);
            if (session) void visit.setCustomer(customer.customer, pickerVersion.current);
            else sell.setDraftCustomer(customer);
          }}
        />
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      {!viewingOrders ? <View style={[styles.context, { backgroundColor: palette.surface, borderBottomColor: palette.borderSubtle }]}>
        <View style={styles.contextRow}>
          {serviceType?.requires_table ? (
            <Pressable
              accessibilityRole="button"
              disabled={Boolean(session) || readOnly}
              onPress={() => setPickingTable(true)}
              style={[styles.tableChip, { borderColor: palette.border }]}
            >
              <MaterialCommunityIcons color={palette.onSurface} name="table-furniture" size={16} />
              <Text style={[styles.contextText, { color: palette.onSurface }]}>
                {tableLabel ? `Table ${tableLabel}` : "Choose a table"}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {guestIdentity}
        {session ? (
          // More actions than fit a phone's width: the row scrolls sideways.
          <ScrollView contentContainerStyle={styles.actionRow} horizontal showsHorizontalScrollIndicator={false} style={styles.actionScroller}>
            <Button compact icon="clipboard-text-outline" mode="text" onPress={() => router.setParams({view:"orders"})}>
              Orders ({session.rounds.filter((round) => round.status !== "Cancelled").length})
            </Button>
            {session.rounds.some((round) => round.status !== "Cancelled") && (!readOnly || session.status === "Settling") ? (
              <Button compact icon="receipt-text-outline" mode="text" onPress={() => setBillOpen(true)}>
                Bill
              </Button>
            ) : null}
            {serviceType?.requires_table && !readOnly ? (
              <>
                <Button compact disabled={visit.busy} mode="text" onPress={() => startTableAction("transfer")}>
                  Move
                </Button>
                <Button compact disabled={visit.busy} mode="text" onPress={() => startTableAction("join")}>
                  Join
                </Button>
              </>
            ) : null}
            <Button compact icon="plus" mode="text" onPress={startNewSale}>
              New sale
            </Button>
          </ScrollView>
        ) : null}
        {session?.preparation_status ? (
          <Text style={[styles.contextMuted, styles.readOnly, { color: palette.onSurfaceMuted }]}>
            Kitchen: {session.preparation_status}
          </Text>
        ) : null}
        {readOnly ? (
          <Text style={[styles.contextMuted, styles.readOnly, { color: palette.warning }]}>
            This visit is {session?.status.toLowerCase()} and can no longer take orders.
          </Text>
        ) : null}
      </View> : null}

      {viewingOrders ? null : showTablePicker ? (
        <>
          <TablePicker
            onCancel={
              tableAction ? () => setTableAction(null) : sell.needsTable ? undefined : () => setPickingTable(false)
            }
            onPick={pickTable}
            prompt={
              tableAction?.kind === "transfer"
                ? "Choose a free table to move this visit to"
                : tableAction?.kind === "join"
                  ? "Tap free tables to join them to this visit"
                  : `Choose a table for ${serviceType?.service_type_name ?? "this order"}`
            }
            selected={tableAction ? tableAction.selection : draft.table ? [draft.table] : []}
          />
          {tableAction ? (
            <View style={[styles.confirmBar, { backgroundColor: palette.surface, borderTopColor: palette.border }]}>
              <Text style={[styles.contextMuted, { color: palette.onSurface }]}>
                {tableAction.selection.length
                  ? `${tableAction.selection.length} table${tableAction.selection.length === 1 ? "" : "s"} selected`
                  : "No table selected"}
              </Text>
              <Button disabled={!tableAction.selection.length || visit.busy} loading={visit.busy} mode="contained" onPress={() => void saveTables()}>
                {tableAction.kind === "transfer" ? "Move here" : "Save tables"}
              </Button>
            </View>
          ) : null}
        </>
      ) : (
        <PosSellingWorkspace
          columns={restaurant.profile.hide_images ? 1 : 2}
          data={items}
          cartItemCount={count}
          onOpenCart={() => setSheetOpen(true)}
          ListHeaderComponent={<>
            {sell.canSwitchPriceList && <Button compact icon="tag-outline" disabled={sell.busy || sell.checking}
              accessibilityLabel="Change restaurant price list" onPress={()=>setPriceListsOpen(true)}>
              Price list: {sell.priceList || "Automatic"}
            </Button>}
            <ProgressBar indeterminate style={styles.progress} visible={menu.isStale} />
            <PosItemSearch inputRef={searchInputRef} onChangeText={setQuery} placeholder="Search the menu" value={query}
              itemGroupFilter={{ value: category, onChange: setCategory, options: (menu.menu?.categories || []).map(row => ({ value: row.item_group, label: row.label })) }}
              scanLabel="Scan receipt KRA PIN" onScanBarcode={canScanPin?()=>setScanPin(true):undefined}
              onSubmit={()=>{if(canScanPin&&receiptPin(query))void acceptScan(query).then(error=>{if(error)toast.warning(error)})}}/>
            {scanPin&&<PosBarcodeScannerModal visible receiptMode onClose={()=>setScanPin(false)} onScan={acceptScan}/>}
          </>}
          ListEmptyComponent={
            !menu.menu && menu.isLoading ? <RestaurantPlaceholder icon="book-open-variant" title="Loading menu" />
            : !menu.menu ? <RestaurantPlaceholder description={menu.error ?? undefined} icon="alert-circle-outline" title="Menu unavailable">
                <Button mode="contained" onPress={menu.reload}>Try again</Button>
              </RestaurantPlaceholder>
            : <RestaurantPlaceholder icon="magnify" title={query ? "No matching items" : "Nothing on this menu"} />
          }
          renderItem={({ item }) => (
            <View style={[styles.menuCell, restaurant.profile.hide_images && styles.menuListCell]}>
              <MenuItemCard
                list={Boolean(restaurant.profile.hide_images)}
                pendingQuantity={sell.pendingQuantities.get(item.item_code) ?? 0}
                currency={currency}
                customizable={modifierGroupsFor(item).length > 0}
                disabled={readOnly || sell.busy || menu.isStale}
                imageUrl={restaurant.profile.hide_images ? null : itemImageUrl(item.image, restaurant.connection.companyUrl)}
                item={item}
                onPress={() => tapItem(item)}
                precision={precision}
                quantity={sell.quantities.get(item.item_code) ?? 0}
              />
            </View>
          )}
        />
      )}

      {priceListsOpen && sell.canSwitchPriceList && <PosPriceListPickerSheet visible automaticOption
        options={sell.priceListOptions} selectedPriceList={draft.price_list}
        onDismiss={()=>setPriceListsOpen(false)}
        onSelect={name=>{
          if(name===draft.price_list)return;
          if(draft.unsent.some(line=>line.pricing_override))
            Alert.alert("Change price list?", "This recalculates the round and removes manual rates and discounts.",[
              {text:"Cancel",style:"cancel"},{text:"Change",onPress:()=>void sell.selectPriceList(name)}]);
          else void sell.selectPriceList(name);
        }}/>}
      <OrderSheet
        context={cartContext}
        approval={sell.removalDescription && sheetOpen ? <ManagerPinSheet inline action="item_removal"
          description={sell.removalDescription} onClose={sell.cancelRemoval} onApproved={sell.approveRemoval} /> : undefined}
        busy={sell.busy}
        checking={sell.checking}
        stockChanged={sell.stockChanged}
        pendingQuantities={sell.pendingQuantities}
        currency={currency}
        draft={draft}
        invoice={sell.pricedInvoice}
        localSubtotal={sell.localSubtotal}
        onClear={() => restaurant.profile.require_manager_pin_item_removal ? sell.clearUnsent() :
          Alert.alert("Clear new items?", "Items that have not been placed are removed.", [
            { style: "cancel", text: "Keep" },
            { onPress: sell.clearUnsent, style: "destructive", text: "Clear" },
          ])
        }
        onClose={sell.removalDescription ? sell.cancelRemoval : () => setSheetOpen(false)}
        onNote={sell.setNote}
        onOrderNote={sell.setOrderNote}
        onPlace={() => void place()}
        onQty={(lineId, qty) => void sell.setQty(lineId, qty)}
        onUom={(lineId, uom) => void sell.setUom(lineId, uom)}
        onPricing={(lineId, override) => void sell.setPricing(lineId, override)}
        onDuplicate={lineId => void sell.duplicateLine(lineId)}
        onTracking={(lineId, tracking) => void sell.setTracking(lineId, tracking)}
        allowRate={Boolean((restaurant.profile.can_take_payment || restaurant.profile.can_manage_restaurant) && restaurant.profile.allow_rate_change)}
        allowDiscount={Boolean((restaurant.profile.can_take_payment || restaurant.profile.can_manage_restaurant) && restaurant.profile.allow_discount_change)}
        menuItems={menu.isStale ? undefined : menu.menu?.items}
        onRemove={sell.removeLine}
        precision={precision}
        readOnly={readOnly}
        title={[serviceType?.service_type_name, tableLabel ? `Table ${tableLabel}` : null].filter(Boolean).join(" · ")}
        visible={sheetOpen}
      />
      {sell.removalDescription && !sheetOpen && <ManagerPinSheet action="item_removal"
        description={sell.removalDescription} onClose={sell.cancelRemoval} onApproved={sell.approveRemoval} />}
      {billOpen && session ? (
        <BillSheet
          key={JSON.stringify([restaurant.connection.companyUrl,restaurant.posProfile,session.name])}
          onClose={() => {setBillOpen(false); void sessionResult.refresh();}}
          onSettled={(settlement) => {
            void printCheckoutReceipt(settlement.invoice);
            setBillOpen(false);
            // Let the bill sheet finish dismissing before the receipt sheet presents.
            setTimeout(() => setSettled(settlement), MODAL_SETTLE_MS);
            draftStore.markOrdersChanged();
            void sessionResult.refresh();
          }}
          session={session}
        />
      ) : null}
      {settled ? (
        <Sheet
          description={`${settled.invoice.doctype} ${settled.invoice.name}`}
          footer={
            <>
              {pending ? (pending.workflow && <Button onPress={()=>{setSettled(null);setTimeout(()=>setBillOpen(true),MODAL_SETTLE_MS);}}>Review approval</Button>) : <>
              <Button disabled={Boolean(receipt.working)} loading={receipt.working === "share"} onPress={() => void receipt.share(settled.invoice)}>
                Share
              </Button>
              <Button
                disabled={Boolean(receipt.working)}
                icon="printer"
                loading={receipt.working === "print"}
                mode="outlined"
                onPress={() => void receipt.print(settled.invoice)}
              >
                Print
              </Button></>}
              <Button
                mode="contained"
                onPress={() => {
                  setSettled(null);
                  startNewSale();
                }}
              >
                New sale
              </Button>
            </>
          }
          onClose={() => {
            setSettled(null);
            startNewSale();
          }}
          title={pending ? pending.title : settled.session.walkout_reason ? "Walkout recorded" :
            settled.invoice.totals.outstanding_amount ? "Invoice submitted" : "Paid"}
          visible
        >
          <Text style={[styles.contextText, { color: palette.onSurface }]}>
            {pending ? pending.message :
              settled.session.walkout_reason ? "The unpaid balance remains due from the customer." :
              settled.invoice.totals.outstanding_amount ? `Outstanding: ${formatMoney(settled.invoice.totals.outstanding_amount, currency, precision)}.` :
              `${formatMoney(settled.invoice.totals.paid_amount ?? settled.invoice.totals.grand_total, currency, precision)} received.`}
            {!pending && settled.invoice.totals.change_amount ? ` Change: ${formatMoney(settled.invoice.totals.change_amount, currency, precision)}.` : ""}
          </Text>
          {!pending && <Text style={[styles.contextMuted, { color: palette.onSurfaceMuted }]}>The tables are free for the next guests.</Text>}
          {receipt.error ? <Text style={{ color: palette.error }}>{receipt.error}</Text> : null}
        </Sheet>
      ) : null}
      {session && viewingOrders ? (
        <RoundsSheet
          presentation="page"
          onAddItems={!readOnly && viewingOrders ? () => router.setParams({view:"menu"}) : undefined}
          addItemsLabel={draft.unsent.length ? `Continue adding items (${draft.unsent.length})` : "Add items"}
          identity={guestIdentity}
          onViewBill={session.rounds.some(round => round.status !== "Cancelled") && (!readOnly || session.status === "Settling") ? () => setBillOpen(true) : undefined}
          busy={visit.busy}
          canCancel={!readOnly && !session.rounds.some((round) => round.status !== "Cancelled")}
          currency={currency}
          onAssignWaiter={() => { pickerVersion.current = session.modified; setWaiterOpen(true); }}
          onCancelVisit={cancelVisit}
          onCancelItems={setCancelOrder}
          hasPendingCancellation={name => {
            if (!restaurant.shift?.cashier) return false;
            try { return cancellationJournal(restaurant.connection.companyUrl, restaurant.shift.cashier, restaurant.posProfile, name).exists(); }
            catch { return true; } // Allow the review to explain a storage failure.
          }}
          onClose={() => router.navigate("/(restaurant)/orders")}
          onOpenTicket={setTicket}
          precision={precision}
          session={session}
          visible
        />
      ) : null}
      {cancelOrder && session && <PlacedCancellationSheet key={cancelOrder} order={cancelOrder}
        onClose={() => setCancelOrder(null)} onApplied={() => {
          setCancelOrder(null); void sessionResult.refresh();
          toast.success("Items cancelled. The remaining order and bill have been updated.");
        }} />}
      {waiterOpen && session ? (
        <Sheet onClose={() => setWaiterOpen(false)} title="Change waiter" visible>
          {(session.available_waiters ?? []).map((user) => (
            <Button
              disabled={visit.busy}
              icon={user.name === session.waiter ? "check" : undefined}
              key={user.name}
              mode={user.name === session.waiter ? "contained-tonal" : "outlined"}
              onPress={() => {
                setWaiterOpen(false);
                if (user.name !== session.waiter) void visit.setWaiter(user.name, pickerVersion.current);
              }}
            >
              {user.full_name || user.name}
            </Button>
          ))}
        </Sheet>
      ) : null}
      {ticket ? <KitchenTicketSheet name={ticket} onClose={() => setTicket(null)} /> : null}
      {variantsFor ? (
        <VariantPickerSheet
          currency={currency}
          error={variantsFor.error}
          itemName={variantsFor.item.item_name}
          loading={variantsFor.loading}
          onClose={() => {
            variantRequest.current += 1;
            setVariantsFor(null);
          }}
          onPick={(variant) => {
            setVariantsFor(null);
            tapItem({ ...variant, has_variants: false, menu_category: variantsFor.item.menu_category });
          }}
          precision={precision}
          variants={variantsFor.variants}
        />
      ) : null}
      {customizing ? (
        <ModifierPickerSheet
          currency={currency}
          groups={customizing.groups}
          itemName={customizing.item.item_name}
          onClose={() => setCustomizing(null)}
          onConfirm={(choices) => {
            const item = customizing.item;
            setCustomizing(null);
            void sell.addItem(item, choices, dismissAfterAdd());
          }}
          precision={precision}
        />
      ) : null}
      {sell.routingIssue ? (
        <KitchenRoutingSheet
          initial={draft.kitchen_routing}
          issue={sell.routingIssue}
          onClose={sell.dismissRouting}
          onConfirm={(routing) => void place(routing)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  menuCell: { flexBasis: "48%", flexGrow: 0 },
  menuListCell: { marginHorizontal: spacing.md, marginTop: spacing.sm, flexBasis: "auto" },
  confirmBar: {
    alignItems: "center",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  customerChip: { flexShrink: 1 },
  guests: { alignItems: "center", flexDirection: "row" },
  shrink: { flexShrink: 1 },
  actionRow: { alignItems: "center", gap: 2, paddingHorizontal: spacing.xs },
  // ScrollViews grow by default; this row must keep its own height so the menu keeps the rest.
  actionScroller: { flexGrow: 0 },
  context: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: spacing.xs },
  contextMuted: { flex: 1, fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
  contextRow: { alignItems: "center", flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.md },
  contextText: { fontFamily: typography.fontFamily.medium, fontSize: typography.size.small },
  readOnly: { paddingHorizontal: spacing.md, paddingTop: spacing.xs },
  progress: { height: 2 },
  root: { flex: 1 },
  tableChip: {
    alignItems: "center",
    borderRadius: radii.pill,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    minHeight: 32,
    paddingHorizontal: spacing.sm,
  },
});
