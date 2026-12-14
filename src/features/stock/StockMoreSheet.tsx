import type { PropsWithChildren } from "react";
import { List } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { router } from "expo-router";
import { useStockAccess } from "./StockLauncher";

export function StockMoreSheet({profile, visible, onClose, children}: PropsWithChildren<{
  profile?: string; visible: boolean; onClose: () => void;
}>) {
  if (!visible) return null;
  return <Sheet title="More" visible onClose={onClose}>
    {profile && <StockMenuItem key={profile} profile={profile} onClose={onClose} />}
    {children}
  </Sheet>;
}

function StockMenuItem({ profile, onClose }: { profile: string; onClose: () => void }) {
  const { cap, isOnline } = useStockAccess(profile);
  if (!isOnline || !(cap?.can_receive || cap?.can_request || cap?.can_create_entry || cap?.can_view_entries || cap?.can_view_requests)) return null;
  return <List.Item title="Stock" left={p => <List.Icon {...p} icon="warehouse" />}
    onPress={() => { onClose(); router.push("/stock"); }} />;
}
