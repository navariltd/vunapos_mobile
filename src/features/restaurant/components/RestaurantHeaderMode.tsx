import { createContext, useContext, useRef, useCallback, useLayoutEffect, type Dispatch, type SetStateAction } from "react";
import { useFocusEffect } from "expo-router";
import type { HeaderMode } from "@/features/shell/components/HeaderModeSelector";

export const RestaurantHeaderModeContext = createContext<Dispatch<SetStateAction<HeaderMode | null>> | null>(null);

/** A focused ordering screen owns the mode rules; chrome only renders the shared control. */
export function useRestaurantHeaderMode(mode: HeaderMode | null) {
  const setMode = useContext(RestaurantHeaderModeContext);
  const latest = useRef(mode);
  // Publish only committed callbacks, before the focus effect registers the control.
  useLayoutEffect(() => {
    latest.current = mode;
  }, [mode]);
  const signature = mode ? JSON.stringify([mode.label, mode.value, mode.options, mode.disabled]) : "";
  useFocusEffect(useCallback(() => {
    const current = signature ? latest.current : null;
    setMode?.(current ? { ...current, onChange: value => latest.current?.onChange(value) } : null);
    return () => setMode?.(null);
  }, [signature, setMode]));
}
