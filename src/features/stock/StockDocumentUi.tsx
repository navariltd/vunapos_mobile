import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, IconButton, List, Menu, Text } from "react-native-paper";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { getPosStatusPresentation } from "@/features/pos/status";
import { createStatusStyles } from "@/features/pos/components/PosInvoiceListItem";
import type { PosInvoiceStatus } from "@/features/pos/types";

export function StockStatus({ label, workflow }: { label: string; workflow?: boolean }) {
  const palette = useSellingPalette();
  const tone = workflow ? "workflow" : ["Received", "Transferred", "Submitted"].includes(label) ? "success" : ["Awaiting receipt", "Partially received"].includes(label) ? "warning" : getPosStatusPresentation({status: label as PosInvoiceStatus}).tone;
  return <Text style={{...createStatusStyles(palette)[tone],alignSelf:"flex-start",borderRadius:12,paddingHorizontal:8,paddingVertical:3,fontSize:12,fontWeight:"600"}}>{label}</Text>;
}

export function StockItems({ columns, rows, mobileLayout = "stacked" }: { columns: string[]; rows: ReactNode[][]; mobileLayout?: "stacked" | "summary" }) {
  const { width } = useWindowDimensions();
  const palette = useSellingPalette();
  const wide = width >= 768;
  const summary = !wide && mobileLayout === "summary" && columns.length === 2;
  return <View>
    {wide && <View style={{flexDirection:"row",gap:16,paddingVertical:8}}>{columns.map((label,index)=><Text key={label} style={{flex:index===0?2:1,fontSize:12,color:palette.onSurfaceMuted}}>{label}</Text>)}</View>}
    {rows.map((cells,index)=><View key={index} style={{flexDirection:wide || summary?"row":"column",gap:12,paddingVertical:12,borderBottomWidth:1,borderColor:palette.borderSubtle}}>
      {summary ? <>
        <View style={{flex:1,minWidth:0}}>{cells[0]}</View>
        <View style={{maxWidth:"40%",flexShrink:1,alignItems:"flex-end"}}>{cells[1]}</View>
      </> : wide ? cells.map((cell,i)=><View key={columns[i]} style={{flex:i===0?2:1,minWidth:0}}>{cell}</View>) : <>
        {cells[0]}<View style={{flexDirection:"row",flexWrap:"wrap",gap:12}}>{cells.slice(1).map((cell,i)=><View key={columns[i+1]} style={{flexGrow:1,flexBasis:"44%",gap:4}}><Text style={{fontSize:12,color:palette.onSurfaceMuted}}>{columns[i+1]}</Text>{cell}</View>)}</View>
      </>}
    </View>)}
  </View>;
}

export const stockDate = (value?: string) => value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
export type Transition = { action: string; next_state: string };
export function StockActions({ actions, disabled, onChoose }: { actions: Transition[]; disabled?: boolean; onChoose: (action: Transition) => void }) {
  const [open, setOpen] = useState(false);
  const palette = useSellingPalette();
  const {width,height}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  if (!actions.length) return null;
  const anchor=<Button mode="contained" icon="chevron-down" buttonColor={palette.primary} textColor={palette.onPrimary} disabled={disabled} onPress={() => setOpen(true)}>Actions</Button>;
  if(width<1024)return <>{anchor}<Modal visible={open && !disabled} transparent animationType="fade" onRequestClose={()=>setOpen(false)}>
    <View style={{flex:1}} accessibilityViewIsModal>
    <Pressable accessibilityRole="button" accessibilityLabel="Close actions menu" onPress={()=>setOpen(false)} style={{position:"absolute",top:0,bottom:0,left:0,right:0,backgroundColor:palette.scrim}}/>
    <View testID="stock-actions-panel" style={{position:"absolute",right:12+insets.right,bottom:insets.bottom+72,width:Math.min(280,width-insets.left-insets.right-24),maxHeight:height-insets.top-insets.bottom-100,borderRadius:12,borderWidth:1,borderColor:palette.border,backgroundColor:palette.surfaceContainerHigh,elevation:8,shadowColor:palette.scrim,shadowOpacity:0.2,shadowRadius:12,shadowOffset:{width:0,height:4}}}>
      <ScrollView keyboardShouldPersistTaps="handled" style={{borderRadius:12}} contentContainerStyle={{padding:4}}>{actions.map(action=><Pressable key={action.action} accessibilityRole="button" onPress={()=>{setOpen(false);onChoose(action)}} style={({pressed})=>({minHeight:48,padding:12,borderRadius:8,justifyContent:"center",backgroundColor:pressed?palette.surfaceContainer:palette.surfaceContainerHigh})}><Text style={{color:palette.onSurface}}>{action.action}</Text></Pressable>)}</ScrollView>
    </View>
    </View>
  </Modal></>;
  return <Menu visible={open && !disabled} contentStyle={{backgroundColor:palette.surfaceContainerHigh,borderWidth:1,borderColor:palette.border,borderRadius:12}} onDismiss={() => setOpen(false)} anchor={anchor}>
    {actions.map(action => <Menu.Item key={action.action} title={action.action} onPress={() => { setOpen(false); onChoose(action); }} />)}
  </Menu>;
}
export function StockRefreshMenu({ disabled, onRefresh }: { disabled?: boolean; onRefresh: () => void }) {
  const [open, setOpen] = useState(false);
  const palette=useSellingPalette();
  return <Menu visible={open && !disabled} contentStyle={{backgroundColor:palette.surface}} onDismiss={() => setOpen(false)} anchor={
    <IconButton icon="dots-horizontal" accessibilityLabel="More actions" disabled={disabled} onPress={() => setOpen(true)} />}>
    <Menu.Item title="Refresh" leadingIcon="refresh" onPress={() => { setOpen(false); onRefresh(); }} />
  </Menu>;
}
export function StockSection({ title, children, expandable = false }: { title: string; children: ReactNode; expandable?: boolean }) {
  const palette = useSellingPalette();
  const [open, setOpen] = useState(false);
  return <View style={{ borderTopWidth: 1, borderColor: palette.borderSubtle, paddingVertical: 12, gap: 8 }}>
    {expandable ? <List.Accordion title={title} expanded={open} onPress={() => setOpen(!open)} style={{ backgroundColor: palette.surface }} titleStyle={{ fontSize: 14, fontWeight: "600" }}>{children}</List.Accordion>
      : <><Text style={{ fontWeight: "600", fontSize: 14 }}>{title}</Text>{children}</>}
  </View>;
}
export function StockValue({ label, value }: { label: string; value?: ReactNode }) {
  const palette = useSellingPalette();
  return <View style={{ gap: 4, paddingVertical: 4 }}><Text style={{ fontSize: 12, color: palette.onSurfaceMuted }}>{label}</Text><Text style={{ fontSize: 14, fontVariant: ["tabular-nums"] }}>{value ?? "—"}</Text></View>;
}
export function StockRoute({ source, transit, destination }: { source?: string; transit?: string; destination?: string }) {
  const palette = useSellingPalette();
  const { width } = useWindowDimensions();
  if (!source && !transit && !destination) return null;
  return <View style={{ flexDirection: width >= 768 ? "row" : "column", gap: 12, padding: 12, borderRadius: 8, backgroundColor: palette.surfaceContainer }}>
    {[["Source warehouse", source], ["Transit warehouse", transit], ["Destination warehouse", destination]].filter(([, value]) => value).map(([label, value]) => <View key={label} style={width >= 768 ? { flex: 1 } : undefined}><StockValue label={label!} value={value} /></View>)}
  </View>;
}
export function StockFooter({ children }: { children: ReactNode }) {
  const palette = useSellingPalette();
  return <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, padding: 12, borderTopWidth: 1, borderColor: palette.borderSubtle, backgroundColor: palette.surface }}>{children}</View>;
}
export function stockItemHeading(purpose: string | undefined, row: { is_finished_item?: number; is_scrap_item?: number }) {
  if (purpose === "Manufacture" || purpose === "Repack") {
    if (row.is_scrap_item) return "Scrap / by-products";
    if (row.is_finished_item) return purpose === "Repack" ? "Produced items" : "Finished goods";
    return purpose === "Repack" ? "Consumed items" : "Consumed materials";
  }
  return ({ "Material Receipt": "Received items", "Material Issue": "Issued items", "Material Transfer": "Transferred items", "Material Transfer for Manufacture": "Materials to transfer" } as Record<string, string>)[purpose || ""] || "Items";
}
