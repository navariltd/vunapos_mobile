import { useCallback, useState } from "react";
import { useIsFocused } from "expo-router";
import { KitchenAlerts } from "@/features/restaurant/components/RestaurantAlerts";
import { FlashList } from "@shopify/flash-list";
import { Platform, Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from "react-native";
import { Button, ProgressBar, Text } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useToast } from "@/components/feedback/ToastProvider";

import { getKitchenBoard } from "@/features/restaurant/api/restaurantApi";
import { ChipRow } from "@/features/restaurant/components/ChipRow";
import { KitchenTicketActions } from "@/features/restaurant/components/KitchenTicketActions";
import { KitchenTicketSheet, lineProgress } from "@/features/restaurant/components/KitchenTicketSheet";
import { PreparationStop } from "@/features/restaurant/components/PreparationStop";
import { FoodExceptions } from "@/features/restaurant/components/FoodExceptions";
import { useSignedInUser } from "@/features/restaurant/hooks/useSignedInUser";
import { RestaurantPlaceholder } from "@/features/restaurant/components/RestaurantPlaceholder";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { useKitchenActions } from "@/features/restaurant/hooks/useKitchenActions";
import { useNow } from "@/features/restaurant/hooks/useNow";
import { usePolledResource } from "@/features/restaurant/hooks/usePolledResource";
import { cardTiming, duration, elapsed } from "@/features/restaurant/logic/kitchenTiming";
import { kitchenDishGroups } from "@/features/restaurant/logic/kitchenDishes";
import { PreparationSheet } from "@/features/restaurant/components/KitchenVisibility";
import type { KitchenAction, KitchenTicketDTO } from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

/** The kitchen board refreshes faster than the floor: new tickets matter to the cooks. */
const KITCHEN_POLL_INTERVAL_MS = 8_000;

/** Kitchen display (KDS): the tickets for the stations this user may work, newest work first. */
export function RestaurantKitchenScreen() {
  const { palette } = useAppearance();
  const { width } = useWindowDimensions();
  const restaurant = useRestaurant();
  const focused = useIsFocused();
  const now = useNow(15_000, "absolute");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [station, setStation] = useState<string | null>(null);
  const [view, setView] = useState<"prepare" | "pickup" | "history">("prepare");
  const history = view === "history";
  const [pages, setPages] = useState(1);
  const [opened, setOpened] = useState<string | null>(null);
  const signedInUser = useSignedInUser();
  const fetcher = useCallback(async () => {
    // Older pages are re-read with the first so the board stays one consistent list.
    const first = await getKitchenBoard(restaurant.connection, {
      pos_profile: restaurant.posProfile,
      station: station ?? undefined,
      history: history ? 1 : 0,
      queue: view === "history" ? undefined : view,
      start: 0,
    });
    let board = first;
    for (let page = 1; page < pages && board.has_more; page += 1) {
      const next = await getKitchenBoard(restaurant.connection, {
        pos_profile: restaurant.posProfile,
        station: station ?? undefined,
        history: history ? 1 : 0,
        queue: view === "history" ? undefined : view,
        start: board.tickets.length,
      });
      board = { ...next, tickets: [...board.tickets, ...next.tickets] };
    }
    return board;
  }, [history, view, pages, restaurant.connection, restaurant.posProfile, station]);
  const board = usePolledResource(
    JSON.stringify(["kitchen", restaurant.posProfile, station, view, pages]),
    fetcher,
    // Switching station or history keeps the current board (and its filters) on screen.
    { intervalMs: KITCHEN_POLL_INTERVAL_MS, keepPreviousData: true },
  );
  const actions = useKitchenActions(board.refresh);
  const columns = width >= 900 ? 3 : width >= 600 ? 2 : 1;

  if (!board.data && board.isLoading) {
    return <RestaurantPlaceholder icon="chef-hat" title="Loading kitchen tickets" />;
  }
  if (!board.data) {
    return (
      <RestaurantPlaceholder description={board.error ?? undefined} icon="alert-circle-outline" title="Kitchen board unavailable">
        <Button mode="contained" onPress={() => void board.refresh()}>
          Try again
        </Button>
      </RestaurantPlaceholder>
    );
  }

  const stations = board.data.stations.filter((row) => row.enabled);
  return (
    <View style={styles.root}>
      {focused && !board.isStale && <KitchenAlerts stations={stations.filter(row => !station || row.name === station).map(row => row.name)} refresh={board.refresh} />}
      <ChipRow
        accessibilityLabel="Kitchen station"
        activeKey={station ?? ""}
        chips={[
          { key: "", label: "All stations" },
          ...stations.map((row) => ({ key: row.name, label: row.ordering_paused ? `${row.station_name} · paused` : row.station_name })),
        ]}
        onChange={(key) => {
          setStation(key || null);
          setPages(1);
        }}
      />
      <ProgressBar indeterminate style={styles.progress} visible={board.isStale} />
      <ChipRow accessibilityLabel="Kitchen queues" activeKey={view} chips={[
        {key:"prepare", label:"To prepare"},
        {key:"pickup", label:`Ready for pickup${!board.isStale && board.data.pickup_count != null ? ` (${board.data.pickup_count})` : ""}`},
        {key:"history", label:"History"},
      ]} onChange={key => { if (key === "prepare" || key === "pickup" || key === "history") {setView(key); setPages(1);} }} />
      <View style={styles.toolbar}>
        <Text style={[styles.meta, { color: board.error ? palette.error : palette.onSurfaceMuted }]}>
          {board.isStale
            ? "Loading…"
            : board.error
              ? "Not refreshed. Retrying."
              : `${board.data.tickets.length} ticket${board.data.tickets.length === 1 ? "" : "s"}`}
        </Text>
        <Button compact onPress={() => setSummaryOpen(true)}>Items to prepare</Button>
      </View>
      <View pointerEvents={board.isStale ? "none" : "auto"} accessibilityElementsHidden={board.isStale}
        importantForAccessibility={board.isStale ? "no-hide-descendants" : "auto"} style={[styles.root, board.isStale && styles.stale]}>
      <FlashList
        contentContainerStyle={styles.list}
        data={board.data.tickets}
        extraData={[now, actions.busy]}
        key={columns}
        keyExtractor={(ticket) => ticket.name}
        ListEmptyComponent={
          <RestaurantPlaceholder
            description={history ? undefined : view === "pickup" ? "Tickets appear here when all their dishes are ready." : "New orders appear here as soon as they are sent."}
            icon="chef-hat"
            title={history ? "No tickets" : view === "pickup" ? "Nothing ready for pickup" : "Nothing to prepare"}
          />
        }
        ListFooterComponent={
          board.data.has_more ? (
            <Button onPress={() => setPages((count) => count + 1)} style={styles.more}>
              Load more
            </Button>
          ) : null
        }
        numColumns={columns}
        refreshControl={<RefreshControl onRefresh={() => void board.refresh()} refreshing={false} />}
        renderItem={({ item }) => (
          <View style={styles.cell}>
            <TicketCard actions={actions} now={now} view={view} onOpen={() => setOpened(item.name)} ticket={item} />
          </View>
        )}
      />
      </View>
      {summaryOpen && <PreparationSheet station={station} label={stations.find(s => s.name === station)?.station_name ?? "All stations"} onClose={() => setSummaryOpen(false)} />}
      {opened ? (
        <KitchenTicketSheet
          name={opened}
          onClose={() => setOpened(null)}
          renderActions={(ticket, refreshTicket) => (<>
            <KitchenTicketActions actions={actions} onClose={() => setOpened(null)} ticket={ticket} />
            {signedInUser && <FoodExceptions key={JSON.stringify(["food", restaurant.connection.companyUrl, signedInUser, restaurant.posProfile, ticket.name])}
              ticket={ticket} user={signedInUser} changed={() => { void refreshTicket(); void board.refresh(); }} />}
            {signedInUser && <PreparationStop key={JSON.stringify([restaurant.connection.companyUrl, signedInUser, restaurant.posProfile, ticket.name])}
              ticket={ticket.name} user={signedInUser} allowed={!!ticket.can_stop_preparation}
              onChanged={() => { void refreshTicket(); void board.refresh(); }} />}
          </>)}
        />
      ) : null}
    </View>
  );
}

function TicketCard({
  ticket,
  now,
  actions,
  onOpen,
  view,
}: {
  ticket: KitchenTicketDTO;
  now: Date;
  actions: ReturnType<typeof useKitchenActions>;
  onOpen: () => void;
  view: "prepare" | "pickup" | "history";
}) {
  const { palette } = useAppearance();
  const { late } = cardTiming(ticket, now);
  const closed = ["Completed", "Cancelled", "Served"].includes(ticket.status);
  const seconds = elapsed(ticket.timing?.sent_at || ticket.sent_at, closed ? ticket.timing?.finished_at : now.toISOString());
  const wait = seconds === null ? null : seconds >= 86400 ? `${Math.floor(seconds/86400)}d ${Math.floor(seconds/3600)%24}h` : duration(seconds);
  const placed = new Date((ticket.placed_at || ticket.sent_at || "").replace(" ", "T"));
  const badge = /^#[0-9a-f]{6}$/i.test(ticket.service_color ?? "") ? ticket.service_color + "47" : palette.surfaceContainer;
  const where = ticket.table_labels ? `Table ${ticket.table_labels}` : ticket.customer_name || ticket.sales_order;
  const toast = useToast();
  const pending = actions.pending(ticket.name);
  const busy = actions.busyControl(ticket.name) !== null;
  const allowed = ticket.available_actions ?? [];
  const start = view === "prepare" && !!ticket.modified && (allowed.includes("Accept") ? "Start cooking" : allowed.includes("Start") ? "Start" : null);
  const serve = view === "pickup" && ticket.status === "Ready" && allowed.includes("Serve");
  const gated = !!start && !pending;
  async function run(action: KitchenAction, quantities?: Record<string, number>) {
    const result = await actions.perform(ticket, action, quantities);
    if (!result.ok) toast.error(result.message);
  }

  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View pointerEvents={gated ? "none" : "auto"} accessibilityElementsHidden={gated}
        importantForAccessibility={gated ? "no-hide-descendants" : "auto"}
        style={[styles.cardBody, gated && {opacity:0.48}, gated && Platform.OS === "android" && Number(Platform.Version) >= 31 && {filter:[{blur:2}]}]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.where, styles.flex, { color: palette.onSurface }]}>{where}</Text>
          {wait && <View accessible accessibilityLabel={`${closed ? "Total time" : "In kitchen"}: ${wait}`} style={styles.timer}>
            <MaterialCommunityIcons name="clock-outline" size={14} color={late ? palette.warning : palette.onSurfaceMuted}/>
            <Text style={[styles.minutes, {color:late ? palette.warning : palette.onSurfaceMuted}]}>{wait}</Text>
          </View>}
          <Pressable accessibilityLabel={`Open ticket ${ticket.name}`} accessibilityRole="button" onPress={onOpen} style={styles.details}>
            <MaterialCommunityIcons name="dots-vertical" size={20} color={palette.onSurfaceMuted}/>
          </Pressable>
        </View>
        <View style={[styles.context, {borderBottomColor:palette.border}]}>
          {ticket.service_type && <Text style={[styles.badge,{backgroundColor:badge,color:palette.onSurface}]}>{ticket.service_type}</Text>}
          <Text style={[styles.meta,{color:palette.onSurfaceMuted,flexShrink:1}]}>
            {[ticket.station_label, ticket.waiter_name || ticket.waiter, (closed || view === "pickup") && ticket.status].filter(Boolean).join(" · ")}
          </Text>
          {Number.isFinite(placed.getTime()) && <Text style={[styles.meta,{color:palette.onSurfaceMuted,marginLeft:"auto"}]}>{placed.toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})}</Text>}
        </View>
        {ticket.remake_of ? <Text style={[styles.meta, { color: palette.warning }]}>Replacement for {ticket.remake_of}</Text> : null}
        {ticket.order_note ? <Text style={[styles.note, { color: palette.onSurface }]}>“{ticket.order_note}”</Text> : null}
        {kitchenDishGroups(ticket.items).map(({ dish: line, addons, modifiers }) => {
            const progress = lineProgress(line);
            const ready = Number(line.ready_qty) > 0 && Number(line.ready_qty) >= line.qty - (line.cancelled_qty || 0) - 0.000001;
            const remaining = Number(line.available_quantities?.Ready || 0);
            const enabled = view === "prepare" && !line.parent_line_id && !busy && !pending && !start && !ready && !!ticket.modified && allowed.includes("Ready") && remaining > 0;
            return (
              <Pressable key={line.line_id} style={styles.line} disabled={!enabled}
                accessibilityRole={view === "prepare" ? "checkbox" : undefined}
                accessibilityState={{checked:ready, disabled:!enabled}}
                onPress={()=>void run("Ready",{[line.line_id]:remaining})}>
                {view === "prepare" && <MaterialCommunityIcons name={ready ? "checkbox-marked-outline" : "checkbox-blank-outline"} color={ready ? palette.primary : palette.onSurfaceMuted} size={22} />}
                <Text style={[styles.qty, { color: palette.onSurface }]}>{line.qty}{line.uom && !["Nos","Each","Unit"].includes(line.uom) ? ` ${line.uom}` : ""}×</Text>
                <View style={styles.flex}>
                  <Text style={[styles.item, { color: palette.onSurface, textDecorationLine:ready && view === "prepare" ? "line-through" : "none" }]}>{line.item_name}</Text>
                  {modifiers.length ? (
                    <Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>{modifiers.map((row) => row.label).join(" · ")}</Text>
                  ) : null}
                  {addons.map(({line:addon,label,note}) => <View key={addon.line_id}>
                    <Text style={[styles.meta, { color: palette.onSurface }]}>+ {addon.qty !== line.qty || addon.uom !== line.uom ? `${addon.qty} ${addon.uom} × ` : ""}{label}</Text>
                    {note ? <Text style={[styles.note, {color:palette.onSurface}]}>{note}</Text> : null}
                  </View>)}
                  {line.note ? <Text style={[styles.note, { color: palette.onSurface }]}>“{line.note}”</Text> : null}
                  {progress ? <Text style={[styles.meta, { color: palette.primary }]}>{progress}</Text> : null}
                </View>
              </Pressable>
            );
          })}
      </View>
      {gated && <View style={styles.startOverlay}>
        <Button mode="contained" disabled={busy} accessibilityLabel={`Start cooking for ${where}, ${ticket.name}`} onPress={()=>start && void run(start)}>Start cooking</Button>
      </View>}
      {(pending || serve) && <View style={styles.cardActions}>
        <Button mode="contained" loading={busy} disabled={busy} onPress={()=>void run(pending?.action || "Serve")}>
          {busy ? "Updating…" : pending ? `Retry ${pending.action}` : "Serve"}
        </Button>
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.lg, borderWidth: 1, overflow: "hidden" },
  cardActions: { paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  cardBody: { gap: 6, padding: spacing.sm },
  cardHeader: { flexDirection: "row", alignItems:"center", gap: spacing.xs },
  details: {minHeight:44,minWidth:44,alignItems:"center",justifyContent:"center"},
  context: {flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:spacing.xs,paddingBottom:spacing.xs,borderBottomWidth:StyleSheet.hairlineWidth},
  badge: {fontSize:typography.size.small,fontFamily:typography.fontFamily.semibold,paddingHorizontal:spacing.xs,paddingVertical:2,borderRadius:radii.sm},
  startOverlay: {...StyleSheet.absoluteFill, alignItems:"center",justifyContent:"center"},
  // FlashList has no column gap: each cell pads half the gap on every side. No flex:
  // FlashList sizes the column, and flex would stretch cells vertically and break measuring.
  cell: { padding: spacing.sm / 2 },
  flex: { flex: 1 },
  item: { fontFamily: typography.fontFamily.semibold, fontSize: 17 },
  line: { flexDirection: "row", minHeight:44, alignItems:"center", gap: spacing.xs },
  list: { padding: spacing.md - spacing.sm / 2 },
  meta: { fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
  minutes: { fontFamily: typography.fontFamily.semibold, fontSize: typography.size.small },
  timer: {flexDirection:"row",alignItems:"center",gap:4},
  more: { marginTop: spacing.xs },
  note: { fontFamily: typography.fontFamily.medium, fontSize: typography.size.small, fontStyle: "italic" },
  qty: { fontFamily: typography.fontFamily.semibold, fontSize: 15, minWidth: 30 },
  progress: { height: 2 },
  root: { flex: 1 },
  stale: { opacity: 0.5 },
  toolbar: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingLeft: spacing.md },
  where: { fontFamily: typography.fontFamily.semibold, fontSize: 16 },
});
