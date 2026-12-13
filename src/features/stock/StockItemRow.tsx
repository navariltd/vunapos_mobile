import { useState } from "react";
import { Pressable, View } from "react-native";
import { Button, Icon, IconButton, List, Text, TextInput } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { formatMoney } from "@/features/restaurant/format";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing } from "@/theme/tokens";
import { code, factorOf, type Line } from "./model";
import { StockTracking } from "./StockTracking";

export function StockItemRow({row, currency, manual, request, inward, warehouse, change, remove, expanded, toggle}:{
  expanded:boolean; toggle:()=>void;
  row: Line; currency: string; manual: boolean; request: boolean; inward: boolean; warehouse: string;
  change: (v:Partial<Line>)=>void; remove:()=>void;
}) {
  const {palette} = useAppearance();
  const [unitsOpen, showUnits] = useState(false);
  const {item,uom} = row;
  const units = [...new Set([item.stock_uom,...(item.uoms ?? []).map(u=>u.uom)])];
  const base = item.rate ?? item.valuation_rate;
  const rate = manual && row.rate !== "" ? Number(row.rate) : base == null ? null : base * factorOf(row);
  const money = (n:number)=>formatMoney(n,currency || item.currency || "");
  const validRate = rate != null && Number.isFinite(rate);
  const amount = validRate && row.qty.trim() && Number.isFinite(Number(row.qty)) ? money(Number(row.qty)*rate) : "—";
  const muted = {color:palette.onSurfaceMuted};
  const tracking = !request && !!(item.has_batch_no || item.has_serial_no);
  const rateLabel = validRate ? <Text variant="bodySmall" style={[muted,{marginLeft:"auto"}]}>{money(rate)} / {uom}</Text> : null;
  const summary = [code(item)!==item.item_name && code(item), (row.qty || "—")+" "+uom, amount!=="—" && amount].filter(Boolean).join(" · ");
  return <View style={{gap:expanded?spacing.xs:0,paddingBottom:expanded?spacing.sm:0,borderBottomWidth:1,borderColor:palette.borderSubtle}}>
    <View style={{flexDirection:"row",alignItems:"center"}}>
      <Pressable accessibilityRole="button" accessibilityState={{expanded}} accessibilityLabel={(expanded?"Collapse ":"Expand ")+code(item)}
        accessibilityValue={{text:summary}} onPress={toggle} style={{minHeight:48,flex:1,flexDirection:"row",alignItems:"center",gap:spacing.xs}}>
        <View style={{flex:1}}>
        <Text variant="titleMedium">{item.item_name || code(item)}</Text>
        {!expanded || (item.item_name && item.item_name !== code(item)) ? <Text variant="bodySmall" style={muted}>{expanded?code(item):summary}</Text> : null}
        </View>
        <Icon source={expanded?"chevron-up":"chevron-down"} size={20} color={palette.onSurfaceMuted}/>
      </Pressable>
      {expanded && <IconButton icon="close" size={18} iconColor={palette.error} style={{width:44,height:44,margin:0}}
        accessibilityLabel={"Remove "+code(item)} onPress={remove}/>}
    </View>
    {expanded && <View style={{flexDirection:"row",alignItems:"flex-start",flexWrap:"wrap",gap:spacing.sm}}>
      <View style={{width:76}}>
        <Text variant="labelSmall" style={muted}>Qty</Text>
        <TextInput dense mode="outlined" accessibilityLabel={"Quantity ("+uom+")"} value={row.qty}
          keyboardType="decimal-pad" onChangeText={qty=>change({qty,tracking:undefined})}/>
      </View>
      <View style={{maxWidth:"45%"}}>
        <Text variant="labelSmall" style={muted}>Unit</Text>
        {units.length>1 ? <Button compact mode="outlined" icon="chevron-down" contentStyle={{flexDirection:"row-reverse",minHeight:44}}
          accessibilityLabel={"Change unit: "+uom} onPress={()=>showUnits(true)}>{uom}</Button> :
          <Text style={{paddingVertical:spacing.sm}}>{uom}</Text>}
      </View>
      <View style={{marginLeft:"auto",alignItems:"flex-end"}}>
        <Text variant="labelSmall" style={muted}>Est. amount</Text>
        <Text variant="titleMedium" style={{paddingVertical:spacing.xs}}>{amount}</Text>
      </View>
    </View>}
    {expanded && manual && <TextInput dense mode="outlined" label="Valuation rate" keyboardType="decimal-pad"
      value={row.rate} onChangeText={value=>change({rate:value})}/>}
    {tracking ? <StockTracking hidden={!expanded} row={row} inward={inward} warehouse={warehouse} change={v=>change({tracking:v})} trailing={rateLabel}/> : expanded && rateLabel}
    {unitsOpen && <Sheet visible title="Select unit" onClose={()=>showUnits(false)}>
      {units.map(unit=><List.Item key={unit} title={unit} onPress={()=>{
        if(unit!==uom) change({uom:unit,rate:"",tracking:undefined});
        showUnits(false);
      }}/>)}
    </Sheet>}
  </View>;
}
