import type { SocketLike } from "@/sync/frappeRealtimeClient";

export function trackAlerts() {
  const seen = new Set<string>();
  return (id: string) => {
    if (seen.has(id)) return false;
    seen.add(id);
    if (seen.size > 5000) seen.delete(seen.values().next().value!);
    return true;
  };
}

export function waiterAlert(raw: unknown, user: string) {
  if (!raw || typeof raw !== "object") return;
  const e = raw as Record<string, unknown>;
  if (!user || e.waiter !== user || typeof e.event_id !== "string" || !e.event_id ||
      typeof e.ticket !== "string" || !e.ticket || typeof e.session !== "string" || !e.session ||
      typeof e.sales_order !== "string" || !e.sales_order || typeof e.table_labels !== "string" ||
      typeof e.station_label !== "string" || typeof e.ready_qty !== "number" || !Number.isFinite(e.ready_qty) || e.ready_qty <= 0) return;
  return { id: e.event_id, message: `Food ready to collect · ${e.table_labels ? "Table " + e.table_labels : e.sales_order} · ${e.station_label} · ${e.ticket}` };
}

export function listenKitchen(socket: SocketLike, stations: string[], notify: (ticket: string, station: string) => void) {
  const join = () => stations.forEach(name => socket.emit("doc_subscribe", "Kitchen Station", name));
  const receive = (raw: unknown) => {
    const e = raw as { kitchen_station?: string; name?: string } | null;
    if (e && typeof e.name === "string" && e.name.trim() && stations.includes(e.kitchen_station ?? ""))
      notify(e.name, e.kitchen_station!);
  };
  socket.on("connect", join);
  socket.on("vunapos_kitchen_ticket_created", receive);
  if (socket.connected) join();
  return () => {
    socket.off("connect", join);
    socket.off("vunapos_kitchen_ticket_created", receive);
    if (socket.connected) stations.forEach(name => socket.emit("doc_unsubscribe", "Kitchen Station", name));
  };
}
