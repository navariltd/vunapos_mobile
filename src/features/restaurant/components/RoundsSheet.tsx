import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Button, IconButton, Menu, Text } from "react-native-paper";

import { Sheet } from "@/features/restaurant/components/Sheet";
import { getPosStatusPresentation } from "@/features/pos/status";
import { createStatusStyles } from "@/features/pos/components/PosInvoiceListItem";
import type { PosInvoiceStatus } from "@/features/pos/types";
import { formatMoney } from "@/features/restaurant/format";
import { kitchenStatusTone } from "@/features/restaurant/theme";
import type { RestaurantSessionDTO } from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

/** Everything placed on a visit, round by round, with each round's kitchen tickets. */
export function RoundsSheet({
  identity,
  presentation = "sheet",
  onAddItems,
  onViewBill,
  addItemsLabel = "Add items",
  visible,
  session,
  currency,
  precision,
  busy,
  canCancel,
  onAssignWaiter,
  onCancelVisit,
  onCancelItems,
  hasPendingCancellation,
  onOpenTicket,
  onClose,
}: {
  identity?: ReactNode;
  presentation?: "sheet" | "page";
  onAddItems?: () => void;
  onViewBill?: () => void;
  addItemsLabel?: string;
  /** Kept mounted and toggled: unmounting a visible iOS modal can leave its window behind. */
  visible: boolean;
  session: RestaurantSessionDTO;
  currency: string;
  precision: number;
  busy: boolean;
  canCancel: boolean;
  onAssignWaiter: () => void;
  onCancelVisit: () => void;
  onCancelItems: (order: string) => void;
  hasPendingCancellation: (order: string) => boolean;
  onOpenTicket: (ticket: string) => void;
  onClose: () => void;
}) {
  const { appearance, palette } = useAppearance();
  return (
    <RoundsFrame
      presentation={presentation}
      onAddItems={onAddItems}
      onViewBill={onViewBill}
      addItemsLabel={addItemsLabel}
      busy={busy}
      customer={session.customer_name || session.customer}
      reference={session.name}
      waiter={session.waiter_name || session.waiter}
      onChangeWaiter={session.available_waiters?.length ? onAssignWaiter : undefined}
      onCancelVisit={canCancel ? onCancelVisit : undefined}
      description={`${session.name} · ${session.customer_name || session.customer} · Waiter: ${session.waiter_name || session.waiter}`}
      footer={
        <>
          {session.available_waiters?.length ? (
            <Button disabled={busy} onPress={onAssignWaiter}>
              Change waiter
            </Button>
          ) : null}
          {canCancel ? (
            <Button disabled={busy} onPress={onCancelVisit} textColor={palette.error}>
              Cancel visit
            </Button>
          ) : null}
        </>
      }
      onClose={onClose}
      title="Placed orders"
      visible={visible}
    >
      {identity}
      {!session.rounds.length ? <Text style={{ color: palette.onSurfaceMuted }}>Nothing has been placed yet.</Text> : null}
      {session.rounds.map((round, index) => {
        const tickets = (session.kitchen_tickets ?? []).filter((ticket) => ticket.sales_order === round.name);
        const cancelled = round.status === "Cancelled";
        const pending = visible && hasPendingCancellation(round.name);
        return (
          <View key={round.name} style={[styles.round, { backgroundColor: palette.surface, borderColor: palette.border }, cancelled && { opacity: 0.55 }]}>
            <View style={styles.roundHeader}>
              <Text style={[styles.roundTitle, { color: palette.onSurface }]}>
                Round {index + 1}
              </Text>
              <Text style={{ ...createStatusStyles(palette)[getPosStatusPresentation({ status: round.status as PosInvoiceStatus }).tone], borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12 }}>{round.status}</Text>
              {round.grand_total !== undefined ? (
              <Text style={[styles.meta, { color: palette.onSurfaceMuted, marginLeft: "auto", fontVariant: ["tabular-nums"] }]}>{formatMoney(round.grand_total, currency, precision)}</Text>
              ) : null}
            </View>
            {round.items
              .filter((line) => !line.parent_line_id)
              .map((line) => (
                <View key={line.line_id} style={styles.line}>
                  <Text style={[styles.qty, { color: palette.onSurface }]}>{line.qty}×</Text>
                  <View style={styles.lineText}>
                    <Text style={[styles.item, { color: palette.onSurface }]}>{line.item_name}</Text>
                    {line.modifiers?.length ? (
                      <Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>{line.modifiers.map((choice) => choice.label).join(" · ")}</Text>
                    ) : null}
                    {line.note ? <Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>“{line.note}”</Text> : null}
                  </View>
                </View>
              ))}
            <View style={styles.roundActions}>
            {tickets.length ? (
              <View style={styles.tickets}>
                {tickets.map((ticket) => {
                  const tone = kitchenStatusTone(ticket.status, appearance === "dark");
                  return (
                    <Pressable
                      accessibilityRole="button"
                      key={ticket.name}
                      onPress={() => onOpenTicket(ticket.name)}
                      style={styles.ticket}
                    >
                      <Text style={[styles.ticketText, { color: palette.onSurface, backgroundColor: tone.fill, borderColor: tone.stroke }]}>
                        {ticket.station_label} · {ticket.status}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {pending || (session.status === "Open" && round.can_cancel_items && !cancelled) ? (
              <Button compact disabled={busy} textColor={palette.error} labelStyle={{fontSize: typography.size.tiny}} contentStyle={{minHeight:44}} onPress={() => onCancelItems(round.name)}>
                {pending ? "Review cancellation" : "Cancel items"}
              </Button>
            ) : null}
            </View>
          </View>
        );
      })}
    </RoundsFrame>
  );
}

function RoundsFrame({presentation,onAddItems,onViewBill,addItemsLabel,busy,children,customer,reference,waiter,onChangeWaiter,onCancelVisit,...props}: {
  customer:string;
  reference:string;
  waiter:string;
  onChangeWaiter?:()=>void;
  onCancelVisit?:()=>void;
  presentation:"sheet"|"page";
  onAddItems?:()=>void;
  onViewBill?:()=>void;
  addItemsLabel:string;
  busy:boolean;
  title:string;
  description:string;
  visible:boolean;
  onClose:()=>void;
  footer:ReactNode;
  children:ReactNode;
}) {
  const {palette}=useAppearance();
  const [menuOpen,setMenuOpen]=useState(false);
  if(presentation==="sheet")return <Sheet {...props}>{children}</Sheet>;
  if(!props.visible)return null;
  return <View style={{flex:1,backgroundColor:palette.surface}}>
    <View style={{flexDirection:"row",alignItems:"center",paddingHorizontal:spacing.sm,borderBottomWidth:1,borderColor:palette.border}}>
      <IconButton icon="arrow-left" accessibilityLabel="Back to open orders" onPress={props.onClose}/>
      <Text style={{flex:1,fontFamily:typography.fontFamily.semibold,fontSize:18,color:palette.onSurface}}>{props.title}</Text>
      {onChangeWaiter || onCancelVisit ? <Menu visible={menuOpen} onDismiss={()=>setMenuOpen(false)} anchor={
        <IconButton icon="dots-vertical" accessibilityLabel="Visit actions" disabled={busy} onPress={()=>setMenuOpen(true)}/>
      }>
        {onChangeWaiter ? <Menu.Item title="Change waiter" leadingIcon="account-switch-outline" onPress={()=>{setMenuOpen(false);onChangeWaiter();}}/> : null}
        {onCancelVisit ? <Menu.Item title="Cancel visit" leadingIcon="close-circle-outline" titleStyle={{color:palette.error}} onPress={()=>{setMenuOpen(false);onCancelVisit();}}/> : null}
      </Menu> : null}
    </View>
    <ScrollView contentContainerStyle={{padding:spacing.md,gap:spacing.sm,paddingBottom:spacing.lg}} keyboardShouldPersistTaps="handled">
      <View style={{gap:spacing.xs}}>
        <Text style={{color:palette.onSurface,fontFamily:typography.fontFamily.medium,fontSize:typography.size.body}}>{customer}</Text>
        <Text style={{color:palette.onSurfaceMuted,fontSize:typography.size.tiny}}>{reference}</Text>
        <Text style={{color:palette.onSurfaceMuted,fontSize:typography.size.tiny}}>Waiter: {waiter}</Text>
      </View>
      <View style={{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm}}>
        {onViewBill ? <Button mode="outlined" icon="receipt-text-outline" textColor={palette.onSurface} onPress={onViewBill}>View bill</Button> : null}
        {onAddItems ? <Button mode="contained" icon="plus" disabled={busy} onPress={onAddItems}>{addItemsLabel}</Button> : null}
      </View>
      {children}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  item: { fontFamily: typography.fontFamily.medium, fontSize: typography.size.body },
  line: { flexDirection: "row", gap: spacing.xs },
  lineText: { flex: 1 },
  meta: { fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
  qty: { fontFamily: typography.fontFamily.semibold, fontSize: typography.size.body, minWidth: 28 },
  round: { borderTopWidth: 1, gap: spacing.sm, paddingVertical: spacing.sm },
  roundHeader: { flexDirection: "row", flexWrap: "wrap", alignItems:"center", gap:spacing.sm },
  roundActions: {flexDirection:"row",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:spacing.xs},
  roundTitle: { fontFamily: typography.fontFamily.semibold, fontSize: typography.size.body },
  ticket: { minHeight:44, justifyContent:"center" },
  ticketText: { borderRadius:radii.sm, borderWidth:1, paddingHorizontal:spacing.sm, paddingVertical:4, fontFamily: typography.fontFamily.medium, fontSize: typography.size.tiny },
  tickets: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
});
