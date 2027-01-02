import { useCallback, useRef } from "react";
import { Keyboard, TextInput } from "react-native";

/** Capture before an add; call the returned function only after acceptance. */
export function useCatalogueSearchKeyboard() {
  const searchInputRef = useRef<TextInput>(null);
  const dismissAfterAdd = useCallback(() => {
    const search = searchInputRef.current;
    const wasSearching = Boolean(search?.isFocused() && Keyboard.isVisible());
    return () => {
      // Never dismiss a picker or another field focused during a slow update.
      if (wasSearching && search && searchInputRef.current === search && search.isFocused()) Keyboard.dismiss();
    };
  }, []);
  return { searchInputRef, dismissAfterAdd };
}
