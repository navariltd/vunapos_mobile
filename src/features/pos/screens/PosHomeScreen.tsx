import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ListRenderItem,
  Pressable,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "react-native-paper";

import { PosSellingWorkspace } from "@/features/pos/components/PosSellingWorkspace";
import { PosCustomerComboBox } from "@/features/pos/components/PosCustomerComboBox";
import type { PosCustomerComboBoxHandle } from "@/features/pos/components/PosCustomerComboBox";
import { PosBarcodeScannerModal } from "@/features/pos/components/PosBarcodeScannerModal";
import { receiptPin } from "../receiptPin";
import { PosItemCard } from "@/features/pos/components/PosItemCard";
import { useCatalogueAddFeedback } from "../hooks/useCatalogueAddFeedback";
import { useCatalogueSearchKeyboard } from "../hooks/useCatalogueSearchKeyboard";
import { PosItemListRow } from "@/features/pos/components/PosItemListRow";
import { PosItemSearch } from "@/features/pos/components/PosItemSearch";
import { PosProductBundleSheet } from "@/features/pos/components/PosProductBundleSheet";
import { PosVariantPickerSheet } from "@/features/pos/components/PosVariantPickerSheet";
import { useToast } from "@/components/feedback/ToastProvider";
import { usePosBarcodeScan } from "@/features/pos/hooks/usePosBarcodeScan";
import { usePosBootstrap } from "@/features/pos/hooks/usePosBootstrap";
import { prepareCatalogueQuery, requiresManualSelection } from "../catalogueSearch";
import { usePosItemSearch } from "@/features/pos/hooks/usePosItemSearch";
import { usePosProductBundle } from "@/features/pos/hooks/usePosProductBundle";
import { usePosTemplateVariants } from "@/features/pos/hooks/usePosTemplateVariants";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useRetailStockRows } from "../hooks/useRetailStockRows";
import { frappeRealtimeClient } from "@/sync/frappeRealtimeClient";
import { restaurantWrite } from "@/features/restaurant/api/restaurantClient";
import type { RetailReply } from "../hooks/useRetailStockRows";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import {
  PosCatalogueItem,
  PosCustomerSearchResult,
  PosOrderType,
  PosSaleCustomer,
  PosTemplateVariant,
} from "@/features/pos/types";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

function itemImageUrl(
  image: string | null | undefined,
  companyUrl?: string | null,
) {
  if (!image?.trim()) return null;
  if (/^https?:\/\//i.test(image)) return image;
  if (!companyUrl) return null;

  try {
    return new URL(image, `${companyUrl.replace(/\/+$/, "")}/`).toString();
  } catch {
    return null;
  }
}

type PosHomeScreenProps = {
  cartItemCount: number;
  onAddToCart: (
    item: PosCatalogueItem,
    currency: string,
    onLocalAdded?: () => void,
  ) => Promise<boolean | string | void> | boolean | string | void;
  onOpenCart: () => void;
  onReceiptPin?: (pin:string)=>void;
  customerSelectionDisabled?: boolean;
  onSelectSaleCustomer?: (customer: PosCustomerSearchResult) => void;
  orderType?: PosOrderType;
  pricingContext?: { customer?: string; priceList?: string };
  refreshKey?: number;
  saleCustomer?: PosSaleCustomer | null;
  showCustomerSelector?: boolean;
  useBootstrapCatalogue?: boolean;
};

export function PosHomeScreen({
  cartItemCount,
  onAddToCart,
  onOpenCart,
  onReceiptPin,
  customerSelectionDisabled = false,
  onSelectSaleCustomer,
  orderType = "Invoice",
  pricingContext,
  refreshKey = 0,
  saleCustomer,
  showCustomerSelector = false,
  useBootstrapCatalogue = false,
}: PosHomeScreenProps) {
  const customerComboRef = useRef<PosCustomerComboBoxHandle>(null);
  const palette = useSellingPalette();
  const { width: windowWidth } = useWindowDimensions();
  const toast = useToast();
  const { companyUrl, sessionId } = useAppSession();
  const { connectionStatus } = useNetworkStatus();
  const isOffline = connectionStatus === "offline";
  const isSalesOrder = orderType === "Order";
  const [searchQuery, setSearchQuery] = useState("");
  const [barcodeScannerVisible, setBarcodeScannerVisible] = useState(false);
  const [pendingItemCode, setPendingItemCode] = useState<string | null>(null);
  const latestAdd = useRef(0);
  const { searchInputRef, dismissAfterAdd } = useCatalogueSearchKeyboard();
  const { counts: addFeedback, begin: beginAddFeedback } = useCatalogueAddFeedback();
  const [addError, setAddError] = useState<string | null>(null);
  const [variantTemplate, setVariantTemplate] =
    useState<PosCatalogueItem | null>(null);
  const [variantActionError, setVariantActionError] = useState<string | null>(
    null,
  );
  const [bundleItem, setBundleItem] = useState<PosCatalogueItem | null>(null);
  const bootstrap = usePosBootstrap({
    manageFreshness: false,
  });
  const itemSearch = usePosItemSearch({
    itemGroups: bootstrap.data?.pos_profile.item_groups,
    customer: useBootstrapCatalogue ? undefined : pricingContext?.customer,
    enabled: true,
    // Bootstrap rows are the local-first catalogue. The hook only falls back
    // to the server for an uncached query or an explicit pricing context,
    // matching the SPA instead of downloading the full catalogue on mount.
    initialItems: bootstrap.data?.items,
    loadAll: !useBootstrapCatalogue,
    posProfile: bootstrap.data?.pos_profile.name,
    priceList: useBootstrapCatalogue ? undefined : pricingContext?.priceList,
    query: onReceiptPin && receiptPin(searchQuery) ? "" : searchQuery,
  });
  const groups = bootstrap.data?.pos_profile.item_groups;
  const scopedPricing = !useBootstrapCatalogue && Boolean(pricingContext?.customer || pricingContext?.priceList);
  const matchedItems = useMemo(() => {
    const needsFallback = (isOffline && !itemSearch.items.length) || (!searchQuery.trim() && !itemSearch.hasLoaded);
    if (!needsFallback) return itemSearch.items;
    const rows = itemSearch.cachedItems?.length ? itemSearch.cachedItems : scopedPricing ? [] : bootstrap.data?.items ?? [];
    const matcher = prepareCatalogueQuery(searchQuery);
    return rows.filter(item => (groups == null || (!!item.item_group && groups.includes(item.item_group))) && matcher.accepts(item));
  }, [isOffline, itemSearch.items, itemSearch.hasLoaded, itemSearch.cachedItems, searchQuery, scopedPricing, bootstrap.data?.items, groups]);
  const profile = bootstrap.data?.pos_profile.name;
  const bindStock = useCallback<Parameters<typeof useRetailStockRows>[2]>(fn =>
    companyUrl && sessionId ? frappeRealtimeClient.bindSocket(companyUrl,sessionId,fn) : () => {}, [companyUrl,sessionId]);
  const readStock = useCallback(async (codes:string[], register:boolean):Promise<RetailReply> => {
    const c = {companyUrl:companyUrl!,sessionId:sessionId!};
    const params = {pos_profile:profile,item_codes:codes};
    return register ? restaurantWrite(c,"vunapos.api.item.subscribe_stock_balances",params) :
      {mapping_revision:null,balances:await restaurantWrite(c,"vunapos.api.item.get_stock_balances",params)};
  },[companyUrl,sessionId,profile]);
  const items = useRetailStockRows(matchedItems, profile && !isOffline ? JSON.stringify([companyUrl,sessionId,profile]) : "", bindStock,readStock);
  const currency = bootstrap.data?.pos_profile.currency || "KES";
  const currencyPrecision = bootstrap.data?.pos_profile.currency_precision ?? 2;
  const hideImages = Boolean(bootstrap.data?.pos_profile.hide_images);
  const hideUnavailableItems = Boolean(
    bootstrap.data?.pos_profile.hide_unavailable_items,
  );
  const barcodeScan = usePosBarcodeScan({
    customer: pricingContext?.customer,
    posProfile: bootstrap.data?.pos_profile.name,
    priceList: pricingContext?.priceList,
  });
  const templateVariants = usePosTemplateVariants({
    customer: pricingContext?.customer,
    enabled: Boolean(variantTemplate),
    posProfile: bootstrap.data?.pos_profile.name,
    priceList: pricingContext?.priceList,
    templateItemCode: variantTemplate?.item_code,
  });
  const productBundle = usePosProductBundle({
    customer: pricingContext?.customer,
    enabled: Boolean(bundleItem),
    itemCode: bundleItem?.item_code,
    posProfile: bootstrap.data?.pos_profile.name,
    priceList: pricingContext?.priceList,
  });
  const handledRefreshKey = useRef(refreshKey);
  const autoAddedSearchKey = useRef<string | null>(null);
  const reloadBootstrap = bootstrap.reload;
  const reloadCatalogue = itemSearch.reload;

  const refreshHome = useCallback(async () => {
    await Promise.all([
      Promise.resolve(bootstrap.reload()),
      itemSearch.reload(),
    ]);
  }, [bootstrap, itemSearch]);

  useEffect(() => {
    if (handledRefreshKey.current === refreshKey) return;
    handledRefreshKey.current = refreshKey;
    reloadBootstrap();
    reloadCatalogue();
  }, [refreshKey, reloadBootstrap, reloadCatalogue]);

  const isOutOfStock = useCallback(
    (item: PosCatalogueItem) =>
      !isSalesOrder &&
      Boolean(item.is_stock_item) &&
      !item.has_variants &&
      !item.is_product_bundle &&
      !item.allow_negative_stock &&
      Number(item.actual_qty || 0) <= 0,
    [isSalesOrder],
  );

  const visibleItems = hideUnavailableItems
    ? items.filter((item) => !isOutOfStock(item))
    : items;
  const itemSearchError = itemSearch.error;

  useEffect(() => {
    const message =
      (bootstrap.data ? bootstrap.error : null) ||
      (visibleItems.length > 0 ? itemSearchError : null) ||
      variantActionError ||
      templateVariants.error ||
      productBundle.error;
    if (!message) return;
    toast.error(message, {
      title: "Could not load catalogue",
      dedupeKey: `catalogue-error:${message}`,
      ...(message === itemSearchError && visibleItems.length > 0
        ? { action: { label: "Retry", onPress: () => void reloadCatalogue() } }
        : {}),
    });
  }, [
    bootstrap.data,
    bootstrap.error,
    itemSearchError,
    productBundle.error,
    reloadCatalogue,
    templateVariants.error,
    toast,
    variantActionError,
    visibleItems.length,
  ]);

  const addItem = useCallback(
    async (item: PosCatalogueItem): Promise<boolean> => {
      if (item.has_variants) {
        setVariantActionError(null);
        setVariantTemplate(item);
        return true;
      }
      if (item.is_product_bundle) {
        setBundleItem(item);
        return true;
      }
      const outOfStock = isOutOfStock(item);
      if (outOfStock) return false;
      const dismissSearch = dismissAfterAdd();

      setAddError(null);
      const attempt = ++latestAdd.current;
      const finishFeedback = beginAddFeedback(item.item_code);
      try {
        const added = await onAddToCart(item, currency, finishFeedback);
        if (added !== false) dismissSearch();
        if (attempt !== latestAdd.current) return added !== false;
        if (added === false) {
          const message = `Could not add ${item.item_name}. Please try again.`;
          setAddError(message);
          toast.error(message, { title: "Could not add item" });
          return false;
        }
        if (typeof added === "string") {
          toast.info(added, { title: "Item added" });
        }
        return true;
      } catch (error) {
        if (attempt !== latestAdd.current) return false;
          setAddError(
            error instanceof Error && error.message
              ? error.message
              : `Could not add ${item.item_name}. Please try again.`,
          );
          toast.error(
            error instanceof Error && error.message
              ? error.message
              : `Could not add ${item.item_name}. Please try again.`,
            { title: "Could not add item" },
          );
        return false;
      } finally {
        finishFeedback();
      }
    },
    [beginAddFeedback, currency, dismissAfterAdd, isOutOfStock, onAddToCart, toast],
  );

  useEffect(() => {
    const searchTerm = searchQuery.trim();
    const candidate = visibleItems.length === 1 ? visibleItems[0] : null;
    const searchKey = candidate
      ? `${searchTerm}:${candidate.item_code}:${pricingContext?.customer || ""}:${pricingContext?.priceList || ""}`
      : null;
    if (
      !bootstrap.data?.pos_profile.automatically_add_filtered_item_to_cart ||
      !searchTerm ||
      !candidate || requiresManualSelection(candidate, searchTerm) ||
      itemSearch.isLoading ||
      pendingItemCode ||
      autoAddedSearchKey.current === searchKey
    ) {
      if (!searchTerm || !candidate) autoAddedSearchKey.current = null;
      return;
    }
    autoAddedSearchKey.current = searchKey;
    void addItem(candidate);
  }, [
    addItem,
    bootstrap.data?.pos_profile.automatically_add_filtered_item_to_cart,
    itemSearch.isLoading,
    visibleItems,
    pendingItemCode,
    pricingContext?.customer,
    pricingContext?.priceList,
    searchQuery,
  ]);

  async function selectVariant(variant: PosTemplateVariant) {
    if (pendingItemCode) return;
    setPendingItemCode(variant.item_code);
    setVariantActionError(null);
    const added = await addItem(variant);
    setPendingItemCode(null);
    if (added) setVariantTemplate(null);
    else
      setVariantActionError(
        `Could not add ${variant.item_name || variant.item_code}. Please try again.`,
      );
  }

  async function confirmBundle() {
    if (!bundleItem) return;
    const bundle = bundleItem;
    setBundleItem(null);
    await addItem({ ...bundle, is_product_bundle: false });
  }

  async function scanBarcode(barcode: string) {
    const pin=receiptPin(barcode);
    if(pin && onReceiptPin){onReceiptPin(pin);setSearchQuery("");return null}
    const result = await barcodeScan.resolve(barcode);
    if (!result.ok) return result.message;
    const item = result.item;
    const outOfStock = isOutOfStock(item);
    if (outOfStock)
      return `${item.item_name || item.item_code} is out of stock.`;
    setSearchQuery("");
    const added = await addItem(item);
    if (added) return null;
    return `Could not add ${item.item_name || item.item_code}. Please try again.`;
  }

  const renderItem = useCallback<ListRenderItem<PosCatalogueItem>>(
    ({ item }) =>
      hideImages ? (
        <PosItemListRow
          currency={currency}
          currencyPrecision={currencyPrecision}
          ignoreStock={isSalesOrder}
          isAdding={pendingItemCode === item.item_code}
          showAddProgress={Boolean(addFeedback[item.item_code])}
          isOffline={isOffline}
          item={item}
          onAdd={addItem}
        />
      ) : (
        <View
          style={{ width: (windowWidth - spacing.md * 2 - spacing.sm) / 2 }}
          testID={`catalogue-cell-${item.item_code}`}
        >
          <PosItemCard
            currency={currency}
            currencyPrecision={currencyPrecision}
            imageUrl={itemImageUrl(item.image, companyUrl)}
            ignoreStock={isSalesOrder}
            isAdding={pendingItemCode === item.item_code}
            showAddProgress={Boolean(addFeedback[item.item_code])}
            isOffline={isOffline}
            item={item}
            onAdd={addItem}
          />
        </View>
      ),
    [addFeedback, addItem, companyUrl, currency, currencyPrecision, hideImages, isOffline, isSalesOrder, pendingItemCode, windowWidth],
  );

  if (bootstrap.isLoading && !bootstrap.data && !bootstrap.isScopeInvalidated)
    return (
      <View style={styles.state}>
        <Text style={[styles.stateText, { color: palette.onSurfaceMuted }]}>
          Loading your POS catalogue…
        </Text>
      </View>
    );
  if (!bootstrap.data || bootstrap.isScopeInvalidated) {
    return (
      <View style={styles.state}>
        <Text style={[styles.errorText, { color: palette.error }]}>
          {bootstrap.error || "Could not load the POS catalogue."}
        </Text>
        <Pressable
          accessibilityLabel="Retry loading POS catalogue"
          onPress={() => void bootstrap.reload()}
          style={[styles.retryButton, { borderColor: palette.border }]}
        >
          <Text style={[styles.retryButtonLabel, { color: palette.onSurface }]}>
            Try again
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View onTouchStart={() => customerComboRef.current?.dismiss()} style={styles.content}>
      <PosSellingWorkspace
        columns={hideImages ? 1 : 2}
        cartItemCount={cartItemCount}
        onOpenCart={onOpenCart}
        data={visibleItems}
        stickyHeaderIndices={[0]}
        ListHeaderComponentStyle={showCustomerSelector ? styles.listHeaderLayer : undefined}
        ListEmptyComponent={
          <View>
            <Text
              style={[
                styles.emptyState,
                { color: itemSearch.error ? palette.error : palette.onSurfaceMuted },
              ]}
            >
              {itemSearch.isLoading
                ? "Searching the catalogue…"
                : itemSearch.error ||
                  "No items found. Try another item name, code, or barcode."}
            </Text>
            {itemSearch.error ? (
              <Pressable
                accessibilityLabel="Retry catalogue search"
                onPress={() => void itemSearch.reload()}
                style={[styles.retryButton, { borderColor: palette.border }]}
              >
                <Text style={[styles.retryButtonLabel, { color: palette.onSurface }]}>Try again</Text>
              </Pressable>
            ) : null}
          </View>
        }
        ListHeaderComponent={
          <View style={[styles.listHeader, { backgroundColor: palette.background }]}>
            {showCustomerSelector && onSelectSaleCustomer ? (
              <View
                style={[
                  styles.customerCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.customerCardLabel, { color: palette.onSurface }]}>
                  Select Customer
                </Text>
                <PosCustomerComboBox
                  accessibilityLabel="Search home customers"
                  allowCustomerCreation={false}
                  disabled={customerSelectionDisabled}
                  floatingOptions
                  onSelect={onSelectSaleCustomer}
                  posProfile={bootstrap.data?.pos_profile.name}
                  ref={customerComboRef}
                  selectedCustomer={saleCustomer}
                />
              </View>
            ) : null}
            <PosItemSearch
              inputRef={searchInputRef}
              compact={windowWidth < 600}
              placeholder={windowWidth < 600 ? "Search items" : undefined}
              onChangeText={setSearchQuery}
              onScanBarcode={() => setBarcodeScannerVisible(true)}
              onSubmit={() => {setAddError(null);const pin=receiptPin(searchQuery);if(pin && onReceiptPin){onReceiptPin(pin);setSearchQuery("")}}}
              scanDisabled={false}
              value={searchQuery}
            />
            {addError ? (
              <Text style={[styles.addError, { color: palette.error }]}>
                {addError}
              </Text>
            ) : null}
          </View>
        }
        renderItem={renderItem}
        refreshControl={
          <RefreshControl
            colors={[palette.primary]}
            onRefresh={() => void refreshHome()}
            refreshing={Boolean(itemSearch.isRefreshing)}
            tintColor={palette.primary}
          />
        }
      />
      <PosBarcodeScannerModal
        isResolving={barcodeScan.isResolving}
        onClose={() => setBarcodeScannerVisible(false)}
        onScan={scanBarcode}
        visible={barcodeScannerVisible}
      />
      <PosVariantPickerSheet
        currency={currency}
        currencyPrecision={currencyPrecision}
        error={variantActionError || templateVariants.error}
        isOffline={isOffline}
        isLoading={templateVariants.isLoading}
        isSelecting={Boolean(pendingItemCode)}
        ignoreStock={isSalesOrder}
        onDismiss={() => {
          if (!pendingItemCode) setVariantTemplate(null);
        }}
        onRetry={templateVariants.reload}
        onSelect={(variant) => void selectVariant(variant)}
        templateName={variantTemplate?.item_name}
        variants={templateVariants.data?.variants ?? []}
        visible={Boolean(variantTemplate)}
      />
      <PosProductBundleSheet
        bundle={productBundle.data}
        error={productBundle.error}
        isAdding={pendingItemCode === bundleItem?.item_code}
        isOffline={isOffline}
        isLoading={productBundle.isLoading}
        itemName={bundleItem?.item_name}
        onConfirm={() => void confirmBundle()}
        onDismiss={() => !pendingItemCode && setBundleItem(null)}
        visible={Boolean(bundleItem)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  customerCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
    marginBottom: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.md,
    zIndex: 2,
  },
  listHeader: { zIndex: 2 },
  listHeaderLayer: { zIndex: 2 },
  customerCardLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.body,
  },
  addError: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.small,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  content: {
    flex: 1,
    position: "relative",
  },
  emptyState: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xxl,
    textAlign: "center",
  },
  errorText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    textAlign: "center",
  },
  retryButton: {
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  retryButtonLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.size.small,
  },
  state: {
    alignItems: "center",
    flex: 1,
    gap: spacing.md,
    justifyContent: "center",
    padding: spacing.xl,
  },
  stateText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.body,
    textAlign: "center",
  },
});
