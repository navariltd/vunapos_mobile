import { useCallback, useEffect, useMemo, useState } from "react";

import { prepareCatalogueQuery, searchCatalogue } from "../catalogueSearch";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { usePosCachedResource } from "@/hooks/usePosCachedResource";
import { PosCatalogueItem } from "@/features/pos/types";
import { FrappeClientError, getVunaMethod } from "@/services/frappeClient";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";

type UsePosItemSearchArgs = {
  itemGroups?: string[] | null;
  customer?: string;
  enabled?: boolean;
  initialItems?: PosCatalogueItem[];
  loadAll?: boolean;
  posProfile: string | undefined;
  priceList?: string;
  query: string;
};

type PosItemSearchResult = {
  cachedItems: PosCatalogueItem[];
  error: string | null;
  hasLoaded: boolean;
  isLoading: boolean;
  isRefreshing?: boolean;
  isStale?: boolean;
  items: PosCatalogueItem[];
  lastUpdated?: number | null;
  reload: () => void | Promise<void>;
};

function mergeCatalogueRows(
  cached: PosCatalogueItem[],
  incoming: PosCatalogueItem[],
) {
  const rows = new Map(cached.map((item) => [item.item_code, item]));
  for (const item of incoming) rows.set(item.item_code, item);
  return [...rows.values()];
}

export function matchesCatalogueQuery(item: PosCatalogueItem, query: string) {
  return prepareCatalogueQuery(query).accepts(item);
}

function serverSearchTerm(query: string) {
  const words = query.trim().split(/\s+/).filter(Boolean);
  return words.reduce((longest, word) => word.length > longest.length ? word : longest, "");
}

/**
 * Searches the live, profile-scoped catalogue after a short typing pause.
 *
 * An empty `loadAll` request deliberately asks Frappe for the full catalogue.
 * Bootstrap is capped for a fast first paint, whereas this request becomes the
 * authoritative catalogue once it arrives and must not silently truncate it.
 */
export function usePosItemSearch({
  itemGroups,
  customer,
  enabled = true,
  initialItems,
  loadAll = false,
  posProfile,
  priceList,
  query,
}: UsePosItemSearchArgs): PosItemSearchResult {
  const { companyUrl, invalidateSession, sessionId } = useAppSession();
  const { connectionStatus } = useNetworkStatus();
  const [debouncedQuery, setDebouncedQuery] = useState(query.trim());
  const normalizedQuery = query.trim();

  // Show bootstrap rows immediately, but always check the server for a typed
  // query: the bootstrap contains only the first 500 items and a local match
  // must not hide additional matching rows outside that snapshot.
  const canUseInitialItems = !customer && !priceList;
  const matcher = useMemo(() => prepareCatalogueQuery(normalizedQuery), [normalizedQuery]);
  const scopeRows = useCallback((rows: PosCatalogueItem[]) => itemGroups == null ? rows
    : rows.filter(item => !!item.item_group && itemGroups.includes(item.item_group)), [itemGroups]);
  const scopedInitial = useMemo(() => canUseInitialItems && initialItems ? scopeRows(initialItems) : [],
    [canUseInitialItems, initialItems, scopeRows]);
  const initialMatches = useMemo(() => normalizedQuery ? scopedInitial.filter(matcher.accepts) : scopedInitial,
    [matcher, normalizedQuery, scopedInitial]);

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedQuery(normalizedQuery), 300);
    return () => clearTimeout(timeout);
  }, [normalizedQuery]);

  const needsServerRequest = Boolean(debouncedQuery || loadAll ||
    (!canUseInitialItems && initialItems !== undefined));
  const cacheKey = useMemo(() =>
    companyUrl && sessionId && posProfile && needsServerRequest
      ? {
          query: {
            ...(itemGroups && { itemGroups: JSON.stringify(itemGroups) }),
            customer: customer || null,
            limit: loadAll && !debouncedQuery ? 0 : 60,
            priceList: priceList || null,
            query: debouncedQuery,
          },
          resource: "catalogue",
          scope: { companyUrl, posProfile, userId: sessionId },
        }
      : null,
    [companyUrl, sessionId, posProfile, needsServerRequest, itemGroups, customer, loadAll, debouncedQuery, priceList]);
  const load = useCallback(async (signal: AbortSignal) => {
    if (!companyUrl || !sessionId || !posProfile) {
      throw new Error("Your POS workspace is still loading.");
    }
    try {
      return await getVunaMethod<PosCatalogueItem[]>(
        companyUrl,
        sessionId,
        "vunapos.api.item.search_items",
        {
          limit: loadAll && !debouncedQuery ? 0 : 60,
          customer,
          pos_profile: posProfile,
          price_list: priceList,
          query: serverSearchTerm(debouncedQuery),
        },
        signal,
      );
    } catch (error) {
      if (error instanceof FrappeClientError && error.code === "session") {
        void invalidateSession();
      }
      throw error;
    }
  }, [
    companyUrl,
    customer,
    debouncedQuery,
    invalidateSession,
    loadAll,
    posProfile,
    priceList,
    sessionId,
  ]);
  const resource = usePosCachedResource({
    cacheKey,
    connectionStatus,
    enabled,
    load,
  });
  const scopedServer = useMemo(() => scopeRows(resource.data ?? []), [resource.data, scopeRows]);
  const items = useMemo(() => {
    if (!resource.data || debouncedQuery !== normalizedQuery)
      return searchCatalogue(initialMatches, normalizedQuery, true);
    const serverItems = /\s/.test(normalizedQuery) ? scopedServer.filter(matcher.accepts) : scopedServer;
    const rows = canUseInitialItems ? mergeCatalogueRows(initialMatches, serverItems) : serverItems;
    return searchCatalogue(rows, normalizedQuery, true);
  }, [resource.data, debouncedQuery, normalizedQuery, scopedServer, matcher, initialMatches, canUseInitialItems]);

  return {
    cachedItems:
      !debouncedQuery && canUseInitialItems && initialItems !== undefined
        ? scopedInitial ?? []
        : !debouncedQuery && loadAll
          ? scopedServer
          : [],
    error: resource.error,
    hasLoaded:
      resource.data !== null ||
      (canUseInitialItems && initialItems !== undefined),
    isLoading:
      normalizedQuery !== debouncedQuery || (Boolean(cacheKey) && resource.isLoading),
    isRefreshing: resource.isRefreshing,
    isStale: resource.isStale,
    items,
    lastUpdated: resource.lastUpdated,
    reload: resource.refresh,
  };
}
