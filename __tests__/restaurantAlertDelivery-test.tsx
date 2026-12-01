import { act, render } from "@testing-library/react-native";
import { AppState } from "react-native";
import { WaiterAlerts } from "@/features/restaurant/components/RestaurantAlerts";
import type { SocketLike } from "@/sync/frappeRealtimeClient";

const mockInfo = jest.fn();
const mockPlayer = { play: jest.fn(), seekTo: jest.fn().mockResolvedValue(undefined), volume: 1 };
let mockEnabled = true;
const mockListeners = new Map<string, (payload?: unknown) => void>();
jest.mock("expo-audio", () => ({ useAudioPlayer: () => mockPlayer }));
jest.mock("@/components/feedback/ToastProvider", () => ({ useToast: () => ({ info: mockInfo }) }));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({ useRestaurant: () => ({
  settings: { sound_settings: { ready: { enabled: mockEnabled, tone: "bell", volume: 35 } } },
  shift: { cashier: "Mary" }, connection: { companyUrl: "site", sessionId: "sid" }, posProfile: "Cafe",
}) }));
jest.mock("@/sync/frappeRealtimeClient", () => ({ frappeRealtimeClient: {
  bindSocket: (_site: string, _sid: string, bind: (s: Partial<SocketLike>) => () => void) =>
    bind({ on: mockListeners.set.bind(mockListeners), off: mockListeners.delete.bind(mockListeners) }),
} }));
const event = { waiter: "Mary", event_id: "1", ticket: "KOT-1", session: "visit", sales_order: "order", table_labels: "1", station_label: "Bar", ready_qty: 1 };

it.each([true, false])("keeps the visual alert and follows configured sound enabled=%s", async (enabled) => {
  const previous = AppState.currentState;
  AppState.currentState = "active";
  try {
    jest.clearAllMocks();
    mockEnabled = enabled;
    const screen = await render(<WaiterAlerts />);
    await act(async () => {
      const receive = mockListeners.get("vunapos_kitchen_ready")!;
      receive(event); receive(event);
    });
    expect(mockInfo).toHaveBeenCalledTimes(1);
    expect(mockPlayer.play).toHaveBeenCalledTimes(enabled ? 1 : 0);
    if (enabled) expect(mockPlayer.volume).toBe(.35);
    await screen.unmount();
    expect(mockListeners.size).toBe(0);
  } finally { AppState.currentState = previous; }
});
