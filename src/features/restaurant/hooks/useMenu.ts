import { useCallback, useEffect, useRef, useState } from "react";

import { getMenu } from "@/features/restaurant/api/restaurantApi";
import { restaurantErrorCode, restaurantWrite } from "../api/restaurantClient";
import { subscribeMenuStock, updateMenuBalances } from "../logic/menuStockRealtime";
import { CONFIGURATION_EVENT, frappeRealtimeClient } from "@/sync/frappeRealtimeClient";
import { POS_PAYMENT_MODES_RESOURCE } from "@/sync/posResourceKeys";
import { useIsFocused } from "expo-router";
import type { MenuDTO } from "../types";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { usePolledResource } from "@/features/restaurant/hooks/usePolledResource";

/**
 * The menu for a service type and table (floor), priced for the customer and
 * price list. Prices and availability are context-specific, so it reloads when
 * any of them changes; `reload` fetches it again (e.g. after MENU_ITEM_NOT_AVAILABLE).
 */
export function useMenu(params: {
  serviceType?: string | null;
  table?: string | null;
  customer?: string | null;
  priceList?: string | null;
  enabled?: boolean;
}) {
  const { connection, posProfile } = useRestaurant();
  const { serviceType, table, customer, priceList, enabled = true } = params;
  const [revision, setRevision] = useState(0);
  const key =
    enabled && serviceType
      ? JSON.stringify([posProfile, serviceType, table ?? "", customer ?? "", priceList ?? "", revision])
      : null;
  const fetcher = useCallback(
    () =>
      getMenu(connection, {
        pos_profile: posProfile,
        service_type: serviceType,
        table,
        customer,
        price_list: priceList,
      }),
    [connection, customer, posProfile, priceList, serviceType, table],
  );
  const warm = useRef<{ key: string; catchUp: () => void } | null>(null);
  const lastMappedKey = useRef<string | null>(null);
  const refreshWarm = useCallback((activeKey: string) => {
    if (warm.current?.key === activeKey) {
      warm.current.catchUp();
      return true;
    }
    // On refocus the resource effect runs before the socket effect reattaches.
    // The new subscription immediately catches up. Skip at most one full fetch
    // if the socket is no longer available.
    const reattaching = lastMappedKey.current === activeKey;
    lastMappedKey.current = null;
    return reattaching;
  }, []);
  const result = usePolledResource(key, fetcher, { intervalMs: 45000, keepPreviousData: true, refreshWarm });
  const reload = useCallback(() => setRevision((current) => current + 1), []);
  const focused = useIsFocused();
  const source = result.data;
  // Menu configuration can change even if no dish has a mapped stock pool.
  useEffect(() => {
    if (!enabled || !serviceType) return;
    return frappeRealtimeClient.bindSocket(connection.companyUrl, connection.sessionId, socket => {
      const configurationChanged = (payload?: unknown) => {
        if ((payload as {resource?: string} | null)?.resource !== POS_PAYMENT_MODES_RESOURCE) reload();
      };
      socket.on(CONFIGURATION_EVENT, configurationChanged);
      return () => socket.off(CONFIGURATION_EVENT, configurationChanged);
    });
  }, [connection.companyUrl, connection.sessionId, enabled, serviceType, reload]);
  const [live, setLive] = useState<{source:MenuDTO; menu:MenuDTO} | null>(null);
  useEffect(() => {
    const snapshot = source?.stock_snapshot;
    const mapping = snapshot?.mapping_revision;
    if (!focused || !key || result.isStale || !source || snapshot?.version !== 1 || !mapping || !Object.keys(snapshot.balances).length) return;
    const apply = (ids:string[], reply:Parameters<typeof updateMenuBalances>[2], verifiedUntil?:number) =>
      setLive(prev => ({source, menu:updateMenuBalances(prev?.source === source ? prev.menu : source, ids, reply, verifiedUntil)}));
    return frappeRealtimeClient.bindSocket(connection.companyUrl, connection.sessionId, socket => {
      const subscription = subscribeMenuStock(socket, snapshot,
        ids => restaurantWrite(connection, "get_menu_stock_balances", {pos_profile:posProfile,mapping_revision:mapping,pool_ids:ids}),
        apply, (error, ids) => {
          if (restaurantErrorCode(error) === "MENU_STOCK_MAPPING_EXPIRED") reload();
          else apply(ids,{mapping_revision:mapping, expires:snapshot.expires,balances:{}});
        });
      warm.current = { key, catchUp: subscription.catchUp };
      lastMappedKey.current = key;
      return () => {
        warm.current = null;
        subscription.dispose();
      };
    });
  }, [connection, focused, key, posProfile, reload, result.isStale, source]);

  // Timed availability (e.g. breakfast until 11:00) expires on the server's schedule.
  const expiresAfter = result.data?.availability_refresh_after;
  useEffect(() => {
    if (!expiresAfter || !Number.isFinite(expiresAfter)) return;
    const timer = setTimeout(reload, Math.min(expiresAfter * 1000, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [expiresAfter, source, reload]);

  // While switching context the previous menu stays on screen (isStale) instead of blanking.
  return { menu: live && live.source === source && !result.isStale ? live.menu : source, error: result.error, isLoading: result.isLoading, isStale: result.isStale, reload };
}
