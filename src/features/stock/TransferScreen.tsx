import {useEffect,useRef,useState} from "react";
import {Alert,View} from "react-native";
import {ActivityIndicator,Button,IconButton,List,Text,TextInput} from "react-native-paper";
import {SafeAreaView} from "react-native-safe-area-context";
import storage from "expo-sqlite/kv-store";
import {KeyboardAwareFormScroll} from "@/components/layout/KeyboardAwareFormScroll";
import {FrappeClientError} from "@/services/frappeClient";
import {useAppearance} from "@/theme/AppearanceProvider";
import {spacing} from "@/theme/tokens";
import {useStockAccess} from "./StockLauncher";
import {ReceiptInspection} from "./ReceiptInspection";
import {receiptQuantities,receiptUnit,receiptFactor,convertReceiptInput,type ReceiveCommand,type Transfer,type Receipt} from "./receiveTransfer";

export function TransferScreen({profile,name,scope,close}:{profile:string;name:string;scope:string|null;close:()=>void}){
  const {cap,isOnline,read,write,error:accessError,retry}=useStockAccess(profile);
  const {palette}=useAppearance();
  const [receipt,open]=useState("");
  const [inspection,inspect]=useState("");
  const [version,refresh]=useState(0);
  const key=JSON.stringify([receipt,version]);
  const [data,setData]=useState<{key:string;transfer?:Transfer;receipt?:Receipt;error?:string}>();
  const [notice,report]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [qty,setQty]=useState<Record<string,string>>({});
  const [units,setUnits]=useState<Record<string,string>>({});
  const [parts,setParts]=useState<Record<string,string[]>>({});
  const journal=scope && JSON.stringify(["stock-receive-v1",scope,profile,name]);
  const [recovery]=useState(()=>{
    try{
      const raw=journal && storage.getItemSync(journal);
      if(!raw)return {command:null};
      const cmd:ReceiveCommand=JSON.parse(raw);
      if(cmd.stock_entry!==name||!cmd.review||!cmd.request_key||!Array.isArray(cmd.quantities)||!cmd.quantities.length)throw Error();
      return {command:cmd};
    }catch{return {command:null,error:"Cannot read the previous receipt attempt. Check this transfer in Desk before receiving again."}}
  });
  const [pending,savePending]=useState<ReceiveCommand|null>(recovery.command);
  const permitted=cap?.can_receive;
  useEffect(()=>{
    if(!permitted||!isOnline)return;
    const ac=new AbortController();
    const load=async()=>receipt?
      {receipt:await read<Receipt>("receipt_details",{stock_entry:name,receipt},ac.signal)}:
      {transfer:await read<Transfer>("stock_entry_details",{stock_entry:name},ac.signal)};
    void load().then(v=>{if(!ac.signal.aborted)setData({key,...v})}).catch(e=>{if(!ac.signal.aborted)setData({key,error:String(e.message||e)})});
    return ()=>ac.abort();
  },[permitted,isOnline,read,name,receipt,key]);
  const current=data?.key===key?data:undefined,t=current?.transfer,r=current?.receipt;
  function reload(){setQty({});setUnits({});setParts({});refresh(v=>v+1)}
  function back(){if(receipt){open("");report("");reload()}else close()}
  async function run(fn:()=>Promise<void>){
    if(lock.current||!isOnline)return;
    lock.current=true;setBusy(true);report("");
    try{await fn()}catch(e){report(e instanceof Error?e.message:"The receipt could not be confirmed.")}finally{lock.current=false;setBusy(false)}
  }
  function forget(){if(journal)storage.removeItemSync(journal);savePending(null)}
  function receive(){
    if(!journal || !t)return;
    let command:ReceiveCommand;
    try{command=pending??{stock_entry:name,review:t.fingerprint!,request_key:"",
      quantities:receiptQuantities(t.items,qty,parts,units)}}
    catch(e){report((e as Error).message);return}
    Alert.alert(pending?"Retry this receipt?":"Receive into "+t.warehouse+"?",
      command.quantities.map(q=>(t.items.find(i=>i.name===q.source_row)?.item_code||q.source_row)+": "+q.qty+" "+q.uom).join("\n"),
      [{text:"Cancel",style:"cancel"},{text:pending?"Retry":"Receive",onPress:()=>void run(async()=>{
        if(!command.request_key)command.request_key="mobile-receive-"+Date.now()+"-"+Math.random().toString(36).slice(2);
        storage.setItemSync(journal,JSON.stringify(command));savePending(command);
        let saved:{name:string};
        try{saved=await write("end_transit",command)}
        catch(e){
          if(e instanceof FrappeClientError && e.code==="api" && (e.status??400)<500){forget();reload();throw e}
          throw Error("Receipt not confirmed. Retry the same quantities to check the result.");
        }
        forget();open(saved.name);reload();
      })}]);
  }
  function complete(action?:string){
    if(!r)return;
    const label=action||"Submit receipt";
    Alert.alert(label+"?",r.name+" · "+cap?.warehouse,[{text:"Cancel",style:"cancel"},{text:label,onPress:()=>void run(async()=>{
      try{await write("complete_receipt",{stock_entry:name,receipt:r.name,review:r.review,...(action?{action}:{})})}finally{reload()}
    })}]);
  }
  const resumable=t?.receipts.some(p=>p.docstatus===0&&!p.has_other_warehouses);
  const accepting=!!t?.fingerprint&&!resumable&&!pending&&!recovery.error&&!!journal;
  if(inspection && permitted)return <ReceiptInspection source={name} receipt={receipt} row={inspection}
    online={isOnline} read={read} write={write} close={()=>{inspect("");reload()}}/>;
  return <SafeAreaView style={{flex:1,backgroundColor:palette.background}}>
    <View style={{flexDirection:"row",alignItems:"center"}}><IconButton icon="arrow-left" accessibilityLabel="Back" onPress={back} disabled={busy}/>
      <View style={{flex:1}}><Text accessibilityRole="header" variant="titleMedium">{receipt||name}</Text>
        <Text variant="bodySmall">{receipt?"Receipt":"Incoming transfer"} · {cap?.warehouse||profile}</Text></View></View>
    <KeyboardAwareFormScroll contentContainerStyle={{padding:spacing.md,gap:spacing.sm}}>
      {!isOnline?<Text>Reconnect to review incoming stock.</Text>:accessError?<Button onPress={retry}>{accessError} · Retry</Button>:
        cap&&!permitted?<Text>Receiving is unavailable for this profile.</Text>:current?.error?<><Text>{current.error}</Text><Button onPress={reload}>Retry</Button></>:
        t?<><Text variant="titleMedium">{t.status}</Text>
          {t.receipts.map(p=><List.Item key={p.name} title={p.name}
            description={p.has_other_warehouses?"Mixed warehouses · review in Desk":p.docstatus===0?"Review draft receipt":"Submitted receipt"}
            disabled={p.has_other_warehouses||busy} onPress={()=>{report("");open(p.name)}}/>)}
          {t.items.map(i=>{const unit=units[i.name]??receiptUnit(i);return <View key={i.name} style={{gap:4,borderBottomWidth:1,borderColor:palette.borderSubtle,paddingBottom:spacing.xs}}>
            <Text variant="titleSmall">{i.item_name||i.item_code}</Text><Text>{Number((i.remaining_qty/receiptFactor(i,unit)).toFixed(i.qty_precision??6))} {unit} remaining</Text>
            {accepting && i.remaining_qty>0 && (i.tracking?.length?i.tracking.map((p,j)=>
              <TextInput key={j} dense mode="outlined" label={[p.batch_no,p.serial_no].filter(Boolean).join(" · ")+" (max "+p.qty+" "+i.stock_uom+")"} keyboardType="decimal-pad"
                value={parts[i.name]?.[j]??""} onChangeText={v=>setParts(all=>{const next=[...(all[i.name]??[])];next[j]=v;return {...all,[i.name]:next}})}/>):
              <><TextInput dense mode="outlined" label={"Accept ("+unit+")"} keyboardType="decimal-pad" value={qty[i.name]??""} onChangeText={v=>setQty(all=>({...all,[i.name]:v}))}/>
              {!!i.uom&&i.uom!==i.stock_uom&&<View style={{flexDirection:"row",flexWrap:"wrap"}}>{[i.uom,i.stock_uom].map(u=><Button key={u} mode={u===unit?"contained-tonal":"text"} accessibilityState={{selected:u===unit}}
                onPress={()=>{setQty(all=>({...all,[i.name]:convertReceiptInput(i,all[i.name]??"",unit,u)}));setUnits(all=>({...all,[i.name]:u}))}}>{u}</Button>)}</View>}</>)}
          </View>})}
          {!!recovery.error && <Text accessibilityRole="alert">{recovery.error}</Text>}
          {!journal && <Text>Reopen the POS shift to verify your cashier before receiving.</Text>}
          {pending && <Text>A previous receipt is unconfirmed. Retry it without changing its quantities.</Text>}
          {(accepting||pending) && <Button mode="contained" disabled={busy||!journal} onPress={receive}>{pending?"Retry same receipt":"Review receipt"}</Button>}
        </>:r?<><Text variant="titleMedium">{r.workflow?.state||(r.docstatus===1?"Submitted":"Draft")}</Text>
          {r.items.map(i=><View key={i.name}><List.Item title={i.item_name||i.item_code}
            description={[i.qty+" "+i.uom,i.inspection?.required||i.inspection?.view_url?i.inspection.status:""].filter(Boolean).join(" · ")}/>
            {(i.inspection?.view_url||i.inspection?.create_url)&&<Button onPress={()=>inspect(i.name)}>
              {i.inspection.view_url?"View inspection":"Inspect item"}</Button>}</View>)}
          {!!r.blocking_reason && <Text>{r.blocking_reason}</Text>}
          {r.inspection_messages.map((m,i)=><Text key={i}>{m}</Text>)}
          {r.docstatus===0&&!r.has_other_warehouses&&!r.blocking_reason && (r.workflow?r.workflow.actions.map(a=><Button disabled={busy} key={a.action} onPress={()=>complete(a.action)}>{a.action}</Button>):
            r.can_submit&&!r.inspection_messages.length && <Button disabled={busy} onPress={()=>complete()}>Submit receipt</Button>)}
          <Button disabled={busy} onPress={reload}>Refresh receipt</Button>
        </>:<ActivityIndicator/>}
      {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
    </KeyboardAwareFormScroll>
  </SafeAreaView>;
}
