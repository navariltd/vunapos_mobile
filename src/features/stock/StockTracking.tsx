import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Button, Text, TextInput } from "react-native-paper";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { postFrappeJsonMethod } from "@/services/frappeClient";
import { code, factorOf, type Allocation, type Line } from "./model";

type Suggestion = { batch_no?: string; serial_no?: string; qty?: number };
export function StockTracking({ row, inward, warehouse, change, trailing, hidden }: {
  hidden?: boolean;
  trailing?: React.ReactNode;
  row: Line; inward: boolean; warehouse: string; change: (rows: Allocation[]) => void;
}) {
  const { companyUrl, sessionId } = useAppSession();
  const [open, show] = useState(false);
  const [attempt, retry] = useState(0);
  const [result, report] = useState<{key:string; error?:string} | null>(null);
  const update = useRef(change);
  useEffect(() => { update.current = change; }, [change]);
  const parts = row.tracking ?? [];
  const serial = !!row.item.has_serial_no, batch = !!row.item.has_batch_no;
  const required = Number(row.qty) * factorOf(row), itemCode = code(row.item);
  const key = JSON.stringify([itemCode,warehouse,required,row.uom,attempt]);
  const auto = !inward && (attempt > 0 || (row.tracking === undefined && !serial));
  const loading = auto && !!(warehouse && companyUrl && sessionId) && Number.isFinite(required) &&
    required > 0 && (!serial || Number.isInteger(required)) && result?.key !== key;
  const error = result?.key === key && result.error;
  useEffect(() => {
    if (!loading || !companyUrl || !sessionId) return;
    const ac = new AbortController();
    void postFrappeJsonMethod<Suggestion[]>(companyUrl, sessionId,
      "erpnext.stock.doctype.serial_and_batch_bundle.serial_and_batch_bundle.get_auto_data",
      { item_code: itemCode, warehouse, has_serial_no: Number(serial), has_batch_no: Number(batch),
        qty: required, based_on: serial ? "FIFO" : "Expiry" }, ac.signal)
      .then(rows => {
        if (ac.signal.aborted) return;
        let left = required;
        const picked: Allocation[] = [];
        for (const r of rows) {
          const qty = Math.min(left, serial ? 1 : Number(r.qty));
          if (qty > 0 && (serial ? r.serial_no : r.batch_no)) {
            picked.push({ batch_no: r.batch_no, serial_no: r.serial_no, qty: String(qty) });
            left -= qty;
          }
          if (left <= 0) break;
        }
        update.current(picked);
        report({key});
      })
      .catch(e => { if (!ac.signal.aborted) report({key,error:e instanceof Error ? e.message : "Suggestions unavailable."}); });
    return () => ac.abort();
  }, [loading, key, required, itemCode, warehouse, serial, batch, companyUrl, sessionId]);
  const total = parts.reduce((n, p) => n + (Number(p.qty) || 0), 0);
  const patch = (i: number, fields: Partial<Allocation>) => change(parts.map((p,j)=>i===j?{...p,...fields}:p));
  // Collapsing a row must not cancel an in-flight warehouse allocation.
  if (hidden) return null;
  return <View>
    <View style={{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:4}}>
      <Button compact icon={open ? "chevron-up" : "chevron-right"} accessibilityState={{expanded:open}}
        contentStyle={{flexDirection:"row-reverse",minHeight:44}} onPress={() => show(!open)}>{serial ? "Serials" : "Batches"} · {total} / {required || 0} {row.item.stock_uom}</Button>
      {trailing}
    </View>
    {loading && <Text>Finding available stock…</Text>}
    {!!error && <Text accessibilityRole="alert">{error}</Text>}
    {open && !loading && <>
      {parts.map((part,i) => <View key={i}>
        {serial && <TextInput label={`Serial number ${i+1}`} value={part.serial_no ?? ""} onChangeText={serial_no=>patch(i,inward ? {serial_no} : {serial_no,batch_no:undefined})}/>}
        {batch && (!serial || inward) && <TextInput label={`Batch number ${i+1}`} value={part.batch_no ?? ""} onChangeText={batch_no=>patch(i,{batch_no})}/>}
        {!serial && <TextInput label={`Batch quantity (${row.item.stock_uom})`} keyboardType="decimal-pad" value={part.qty} onChangeText={qty=>patch(i,{qty})}/>}
        <Button onPress={()=>change(parts.filter((_,j)=>j!==i))}>Remove allocation {i+1}</Button>
      </View>)}
      <Button onPress={()=>change([...parts,{qty:serial?"1":String(Math.max(0,required-total))}])}>Add {serial ? "serial" : "batch"}</Button>
      {!inward && <Button onPress={()=>retry(n=>n+1)}>Suggest from warehouse</Button>}
    </>}
  </View>;
}
