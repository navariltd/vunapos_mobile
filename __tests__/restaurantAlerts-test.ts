import { listenKitchen, trackAlerts, waiterAlert } from "@/features/restaurant/logic/kitchenAlerts";

const ready = { waiter: "Mary", event_id: "ready-1", ticket: "KOT-1", session: "visit", sales_order: "SO-1",
  table_labels: "2", station_label: "Coffee", ready_qty: 1 };

it("addresses ready portions to the assigned waiter, including takeaway", () => {
  expect(waiterAlert(ready, "Mary")?.message).toContain("Table 2 · Coffee · KOT-1");
  expect(waiterAlert({ ...ready, table_labels: "" }, "Mary")?.message).toContain("SO-1");
  expect(waiterAlert(ready, "Peter")).toBeUndefined();
  expect(waiterAlert({ ...ready, ready_qty: 0 }, "Mary")).toBeUndefined();
  expect(waiterAlert({ ...ready, event_id: "" }, "Mary")).toBeUndefined();
});

it("drops duplicate deliveries, not later partial-ready events on the same ticket", () => {
  const first = trackAlerts();
  expect([first("ready-1"), first("ready-1"), first("ready-2")]).toEqual([true, false, true]);
});

it("subscribes only to the displayed stations, rejoins after reconnect and releases rooms", () => {
  const listeners = new Map<string, (payload?: unknown) => void>();
  const socket = { connected: true, emit: jest.fn(), disconnect: jest.fn(), on: listeners.set.bind(listeners), off: listeners.delete.bind(listeners) };
  const notify = jest.fn();
  const release = listenKitchen(socket, ["Coffee"], notify);
  listeners.get("connect")!();
  expect(socket.emit.mock.calls).toEqual(Array(2).fill(["doc_subscribe", "Kitchen Station", "Coffee"]));
  listeners.get("vunapos_kitchen_ticket_created")!({ name: "KOT-1", kitchen_station: "Grill" });
  listeners.get("vunapos_kitchen_ticket_created")!({ name: "KOT-2", kitchen_station: "Coffee" });
  expect(notify.mock.calls).toEqual([["KOT-2", "Coffee"]]);
  release();
  expect(listeners.size).toBe(0);
  expect(socket.emit).toHaveBeenLastCalledWith("doc_unsubscribe", "Kitchen Station", "Coffee");
});
