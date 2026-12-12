import type { PropsWithChildren } from "react";
import { List } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { StockLauncher } from "./StockLauncher";

export function StockMoreSheet({profile, visible, onClose, children}: PropsWithChildren<{
  profile?: string; visible: boolean; onClose: () => void;
}>) {
  function menu(launch?: () => void) {
    if (!visible) return null;
    return <Sheet title="More" visible onClose={onClose}>
      {launch && <List.Item title="Stock" left={p => <List.Icon {...p} icon="warehouse" />}
        onPress={() => { onClose(); launch(); }} />}
      {children}
    </Sheet>;
  }
  return profile ? <StockLauncher key={profile} profile={profile} renderTrigger={menu} /> : menu();
}
