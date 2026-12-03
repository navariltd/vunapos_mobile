import { useAudioPlayer, type AudioPlayer } from "expo-audio";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { AppState } from "react-native";

import { useToast } from "@/components/feedback/ToastProvider";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { listenKitchen, trackAlerts, waiterAlert } from "@/features/restaurant/logic/kitchenAlerts";
import { draftStore } from "@/features/restaurant/state/draftStore";
import { frappeRealtimeClient } from "@/sync/frappeRealtimeClient";

const tones = {
  chime: require("../../../../assets/sounds/chime.wav"),
  bell: require("../../../../assets/sounds/bell.wav"),
  "double-beep": require("../../../../assets/sounds/double-beep.wav"),
  "soft-ding": require("../../../../assets/sounds/soft-ding.wav"),
};
// volume is a setter on the native audio object, not component state.
async function playTone(player: AudioPlayer, volume: number) {
  player.volume = volume;
  await player.seekTo(0);
  if (AppState.currentState === "active") player.play();
}
function useAlert(kind: "newKot" | "ready") {
  const { settings, connection, posProfile } = useRestaurant();
  const pref = settings.sound_settings?.[kind];
  const tone = pref?.tone && Object.hasOwn(tones, pref.tone) ? pref.tone as keyof typeof tones : kind === "ready" ? "bell" : "chime";
  const player = useAudioPlayer(tones[tone]);
  const toast = useToast();
  const seen = useMemo(() => trackAlerts(), [connection.companyUrl, connection.sessionId, posProfile]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastSound = useRef(0);
  return useCallback((id: string, message: string) => {
    if (AppState.currentState !== "active" || !seen(id)) return false;
    toast.info(message);
    const volume = Math.max(0, Math.min(100, pref?.volume ?? 70)) / 100;
    if (pref?.enabled !== false && volume > 0 && Date.now() - lastSound.current >= 1000) {
      lastSound.current = Date.now();
      void playTone(player, volume).catch(() => { /* The visible alert remains available without audio. */ });
    }
    return true;
  }, [seen, toast, pref, player]);
}

export function WaiterAlerts() {
  const { connection, shift } = useRestaurant();
  const notify = useAlert("ready");
  const user = shift?.cashier;
  useEffect(() => {
    if (!user) return;
    return frappeRealtimeClient.bindSocket(connection.companyUrl, connection.sessionId, socket => {
      const receive = (raw: unknown) => {
        const event = waiterAlert(raw, user);
        if (event && notify(event.id, event.message)) draftStore.markOrdersChanged();
      };
      socket.on("vunapos_kitchen_ready", receive);
      return () => { socket.off("vunapos_kitchen_ready", receive); };
    });
  }, [connection, user, notify]);
  return null;
}

export function KitchenAlerts({ stations, refresh }: { stations: string[]; refresh: () => Promise<void> }) {
  const { connection } = useRestaurant();
  const notify = useAlert("newKot");
  const stationKey = JSON.stringify(stations);
  useEffect(() => frappeRealtimeClient.bindSocket(connection.companyUrl, connection.sessionId,
    socket => listenKitchen(socket, JSON.parse(stationKey), (ticket) => {
      if (notify(ticket, `New kitchen ticket · ${ticket}`)) void refresh();
    })), [connection, stationKey, notify, refresh]);
  return null;
}
