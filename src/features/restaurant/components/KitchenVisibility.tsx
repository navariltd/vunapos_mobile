import { useCallback, useState } from "react";
import { View } from "react-native";
import { ActivityIndicator, Button, List, Text } from "react-native-paper";
import { getItemsToPrepare } from "@/features/restaurant/api/restaurantApi";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { useNow } from "@/features/restaurant/hooks/useNow";
import { usePolledResource } from "@/features/restaurant/hooks/usePolledResource";
import { duration, elapsed, stages } from "@/features/restaurant/logic/kitchenTiming";
import type { KitchenTicketDTO } from "@/features/restaurant/types";
import { spacing, typography } from "@/theme/tokens";
import { useAppearance } from "@/theme/AppearanceProvider";

export function PreparationSheet({ station, label, onClose }: { station: string | null; label: string; onClose: () => void }) {
  const { connection, posProfile } = useRestaurant();
  const fetcher = useCallback(() => getItemsToPrepare(connection, posProfile, station ?? undefined), [connection, posProfile, station]);
  const result = usePolledResource(JSON.stringify(["prep", posProfile, station]), fetcher, { intervalMs: 15000 });
  return <Sheet visible title="Items to prepare" description={label} onClose={onClose}>
    {result.error ? <><Text>Quantities could not be refreshed. {result.error}</Text>
      <Button onPress={() => void result.refresh()}>Try again</Button></> : !result.data ? <ActivityIndicator accessibilityLabel="Loading quantities" /> : <>
      {result.data.partial && <Text>Partial totals: only the first 1,000 tickets are included.</Text>}
      {!result.data.items.length && <Text>No items waiting for preparation.</Text>}
      {result.data.items.map(row => <View key={JSON.stringify([row.item_code, row.uom])} style={{ flexDirection: "row", gap: spacing.sm }}>
        <Text style={{ flex: 1 }}>{row.item_name}</Text>
        <Text variant="titleSmall">{row.remaining.toLocaleString(undefined, { maximumFractionDigits: 6 })} {row.uom}</Text>
      </View>)}
    </>}
  </Sheet>;
}

export function TicketTimings({ ticket }: { ticket: KitchenTicketDTO }) {
  const {palette}=useAppearance();
  const [expanded, setExpanded] = useState(false);
  const now = useNow(15000, "absolute");
  const timing = ticket.timing;
  if (!timing?.stages) return null;
  return <List.Accordion title="Kitchen timings" expanded={expanded} onPress={()=>setExpanded(!expanded)} style={{backgroundColor:palette.background,borderTopWidth:1,borderColor:palette.border,paddingVertical:0}} titleStyle={{fontSize:typography.size.small,color:palette.onSurface}}>
    {expanded && timing.stages.map(row => {
      const batches = timing.batches?.filter(batch => batch.stage === row.stage) ?? [];
      return <View key={row.stage} style={{ paddingVertical: spacing.xs }}>
        <Text variant="titleSmall">{stages[row.stage]?.[0]}</Text>
        {row.pending && <Text>{stages[row.stage]?.[1]} · {duration(elapsed(row.since, now.toISOString()))}</Text>}
        {!row.pending && !batches.length && <Text>No recorded time</Text>}
        {batches.map((batch, i) => {
          const item = ticket.items.find(line => line.line_id === batch.line_id);
          return <Text key={i}>{batch.qty} {item?.uom} × {item?.item_name ?? batch.line_id} · {duration(batch.seconds)}</Text>;
        })}
      </View>;
    })}
  </List.Accordion>;
}
