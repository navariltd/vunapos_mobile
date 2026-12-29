import {useEffect,useRef,useState} from "react";
import {Alert,View,useWindowDimensions} from "react-native";
import {ActivityIndicator,Button,IconButton,List,Text} from "react-native-paper";
import {SafeAreaView} from "react-native-safe-area-context";
import storage from "expo-sqlite/kv-store";
import {KeyboardAwareFormScroll} from "@/components/layout/KeyboardAwareFormScroll";
import {FrappeClientError} from "@/services/frappeClient";
import {useSellingPalette} from "@/theme/useSellingPalette";
import {spacing} from "@/theme/tokens";
import {useStockAccess} from "./StockLauncher";
import {ReceiptInspection} from "./ReceiptInspection";
import {receiptQuantities,type ReceiveCommand,type Transfer,type Receipt} from "./receiveTransfer";
import {ReceiveStockForm} from "./ReceiveStockForm";
import {StockActions,StockFooter,StockRefreshMenu,StockRoute,StockSection,StockValue,StockStatus,StockItems,stockDate} from "./StockDocumentUi";
import { requiresWorkflowConfirmation } from "./workflowConfirmation";
import {Sheet} from "@/features/restaurant/components/Sheet";
import {ReturnRequests} from "@/features/returns/ReturnRequests";

export function TransferScreen({profile,name,scope,close}:{profile:string;name:string;scope:string|null;close:()=>void}){
  const {cap,isOnline,read,write,error:accessError,retry}=useStockAccess(profile);
  const sellingPalette=useSellingPalette();
  const wide=useWindowDimensions().width>=1024;
  const [receipt,open]=useState("");
  const [inspection,inspect]=useState("");
  const [version,refresh]=useState(0);
  const key=JSON.stringify([receipt,version]);
  const [data,setData]=useState<{key:string;transfer?:Transfer;receipt?:Receipt;error?:string}>();
  const [notice,report]=useState("");
  const [busy,setBusy]=useState(false);
  const [reviewDrafts,setReviewDrafts]=useState(false);
  const [receiving,setReceiving]=useState(false);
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
    try{command=pending??{stock_entry:name,review:t.fingerprint!,request_key:"",save_draft:true,
      quantities:receiptQuantities(t.items,qty,parts,units)}}
    catch(e){report((e as Error).message);return}
    const execute=()=>void run(async()=>{
        if(!command.request_key)command.request_key="mobile-receive-"+Date.now()+"-"+Math.random().toString(36).slice(2);
        storage.setItemSync(journal,JSON.stringify(command));savePending(command);
        let saved:{name:string};
        try{saved=await write("end_transit",command)}
        catch(e){
          if(e instanceof FrappeClientError && e.code==="api" && (e.status??400)<500){forget();reload();throw e}
          throw Error("Receipt not confirmed. Retry the same quantities to check the result.");
        }
        forget();setReceiving(false);open(saved.name);reload();
      });
    if(pending)Alert.alert("Retry this receipt?","Retry the original quantities to check the result.",[{text:"Cancel",style:"cancel"},{text:"Retry",onPress:execute}]);
    else execute();
  }
  function complete(action?:string){
    if(!r)return;
    const label=action||"Submit receipt";
    const execute=()=>void run(async()=>{
      try{await write("complete_receipt",{stock_entry:name,receipt:r.name,review:r.review,...(action?{action}:{})})}finally{reload()}
    });
    const transition=r.workflow?.actions.find(row=>row.action===action);
    if(transition && !requiresWorkflowConfirmation(transition)){execute();return;}
    Alert.alert(label+"?",r.name+" · "+cap?.warehouse,[{text:"Cancel",style:"cancel"},{text:label,onPress:execute}]);
  }
  const resumable=t?.receipts.some(p=>p.docstatus===0&&!p.has_other_warehouses);
  const accepting=!!t?.fingerprint&&!resumable&&!pending&&!recovery.error&&!!journal;
  if(inspection && permitted)return <ReceiptInspection source={name} receipt={receipt} row={inspection}
    online={isOnline} read={read} write={write} close={()=>{inspect("");reload()}}/>;
  if(receiving && t && permitted && !pending && !resumable)return <ReceiveStockForm transfer={t} qty={qty} setQty={setQty} units={units} setUnits={setUnits} parts={parts} setParts={setParts}
    busy={busy} online={isOnline} error={notice} onBack={()=>setReceiving(false)} onReceive={receive}/>;
  const actions=isOnline && (accepting || pending || resumable || (r?.docstatus===0 && !r.has_other_warehouses && !r.blocking_reason && (r.workflow?.actions.length || (!r.workflow && r.can_submit && !r.inspection_messages.length)))) ? <>
    {(accepting||pending) && <Button mode="contained" buttonColor={sellingPalette.primary} textColor={sellingPalette.onPrimary} disabled={busy||!journal||!t} onPress={()=>pending?receive():setReceiving(true)}>{pending?"Retry same receipt":"Receive stock"}</Button>}
    {resumable && <Button mode="contained" buttonColor={sellingPalette.primary} textColor={sellingPalette.onPrimary} disabled={busy} onPress={()=>setReviewDrafts(true)}>Review draft receipts</Button>}
    {r?.docstatus===0&&!r.has_other_warehouses&&!r.blocking_reason && (r.workflow?<StockActions disabled={busy} actions={r.workflow.actions} onChoose={a=>complete(a.action)}/>:
      r.can_submit&&!r.inspection_messages.length && <Button mode="contained" buttonColor={sellingPalette.primary} textColor={sellingPalette.onPrimary} disabled={busy} onPress={()=>complete()}>Submit receipt</Button>)}
  </> : null;
  return <SafeAreaView style={{flex:1,backgroundColor:sellingPalette.surface}}>
    <View style={{flexDirection:"row",alignItems:"center"}}><IconButton icon="arrow-left" accessibilityLabel="Back" onPress={back} disabled={busy}/>
      <View style={{flex:1}}><Text accessibilityRole="header" variant="titleMedium">{receipt||name}</Text>
        <Text variant="bodySmall">{receipt?"Receipt":"Incoming transfer"} · {stockDate(r?.posting_date || t?.posting_date)}</Text></View><StockRefreshMenu disabled={busy} onRefresh={reload}/>{wide && <View style={{flexDirection:"row",gap:8}}>{actions}</View>}</View>
    <KeyboardAwareFormScroll contentContainerStyle={{padding:spacing.md,gap:spacing.sm}}>
      {!isOnline?<Text>Reconnect to review incoming stock.</Text>:accessError?<Button onPress={retry}>{accessError} · Retry</Button>:
        cap&&!permitted?<Text>Receiving is unavailable for this profile.</Text>:current?.error?<><Text>{current.error}</Text><Button onPress={reload}>Retry</Button></>:
        t?<><StockStatus label={t.status}/>
          <StockRoute source={t.from_warehouse || "See items"} transit={t.to_warehouse || "See items"} destination={t.warehouse}/>
          {t.receipts.filter(p=>p.docstatus===0&&!p.has_other_warehouses).length>1 && <Text accessibilityRole="alert">Multiple draft receipts exist. Select the receipt to review. Other drafts will not be submitted or deleted.</Text>}
          {!!t.receipts.length && <Text variant="titleSmall">Receipts{reviewDrafts?" · Select a receipt":""}</Text>}
          {t.receipts.map(p=><List.Item key={p.name} title={p.name}
            description={p.has_other_warehouses?"Mixed warehouses · review in Desk":p.docstatus===0?"Review draft receipt":p.docstatus===2?"Cancelled receipt":"Submitted receipt"}
            disabled={p.has_other_warehouses||busy} onPress={()=>{report("");open(p.name)}}/>)}
          <StockItems columns={["Item","Sent","Received","Remaining"]} rows={t.items.map(i=>{return [<View key="item" style={{gap:4}}>
            <Text variant="titleSmall">{i.item_name||i.item_code}</Text><Text variant="bodySmall">{i.item_code}</Text>
            {!!i.source_warehouse && i.source_warehouse!==t.from_warehouse && <StockValue label="Source warehouse" value={i.source_warehouse}/>}
            {!!i.transit_warehouse && i.transit_warehouse!==t.to_warehouse && <StockValue label="Transit warehouse" value={i.transit_warehouse}/>}
            {!!(i.batch_no || i.serial_no) && <Text variant="bodySmall">{[i.batch_no,i.serial_no].filter(Boolean).join(" · ")}</Text>}
            {!!i.tracking?.length && <StockSection title="Batch / serial details" expandable>{i.tracking.map((part,index)=><Text variant="bodySmall" key={index}>{[part.batch_no,part.serial_no].filter(Boolean).join(" · ")} · {part.qty} {i.stock_uom}</Text>)}</StockSection>}
          </View>,<View key="sent"><Text>{i.qty==null?"—":`${i.qty} ${i.uom}`}</Text><Text variant="bodySmall">{i.stock_qty ?? "—"} {i.stock_uom}</Text></View>,
            <Text key="received">{i.received_qty==null?"—":`${i.received_qty} ${i.stock_uom}`}</Text>,<Text key="remaining" style={{fontWeight:"600",fontVariant:["tabular-nums"]}}>{i.remaining_qty} {i.stock_uom}</Text>];})}/>
          {!!recovery.error && <Text accessibilityRole="alert">{recovery.error}</Text>}
          {!journal && <Text>Reopen the POS shift to verify your cashier before receiving.</Text>}
          {pending && <Text>A previous receipt is unconfirmed. Retry it without changing its quantities.</Text>}
          <StockSection title="Additional information" expandable><StockValue label="Company" value={t.company}/><StockValue label="Created by" value={t.owner}/>{!!t.remarks && <StockValue label="Notes" value={t.remarks}/>}</StockSection>
        </>:r?<><StockStatus label={r.workflow?.state||(r.docstatus===1?"Submitted":r.docstatus===2?"Cancelled":"Draft")} workflow={!!r.workflow}/>
          <Button textColor={sellingPalette.primary} onPress={back}>Source transfer · {name}</Button>
          <StockRoute destination={r.warehouse || cap?.warehouse}/>
          {!!r.blocking_reason && <Text accessibilityRole="alert" style={{color:sellingPalette.error}}>{r.blocking_reason}</Text>}
          {r.inspection_messages.map((m,i)=><Text key={i}>{m}</Text>)}
          <StockItems columns={["Item","Received","Quality inspection"]} rows={r.items.map(i=>[<View key="item"><Text variant="titleSmall">{i.item_name||i.item_code}</Text>
            <Text variant="bodySmall">{i.item_code}</Text>
            {!!i.source_warehouse && <StockValue label="From transit warehouse" value={i.source_warehouse}/>}
            {!!(i.batch_no||i.serial_no) && <Text variant="bodySmall">{[i.batch_no,i.serial_no].filter(Boolean).join(" · ")}</Text>}
            </View>,<View key="qty"><Text>{i.qty} {i.uom}</Text>{i.stock_qty!=null && <Text variant="bodySmall">{i.stock_qty} {i.stock_uom}</Text>}</View>,<View key="inspection">
            <Text>{i.inspection?.status || "—"}</Text>
            {(i.inspection?.view_url||i.inspection?.create_url)&&<Button textColor={sellingPalette.primary} onPress={()=>inspect(i.name)}>
              {i.inspection.view_url?"View inspection":"Inspect item"}</Button>}</View>])}/>
          {r.docstatus === 1 && <ReturnRequests profile={profile} context="Depot" sourceDoctype="Stock Entry" sourceName={r.name} />}
          <StockSection title="Additional information" expandable><StockValue label="Company" value={r.company}/><StockValue label="Created by" value={r.owner}/>{r.workflow && <StockValue label="Workflow" value={r.workflow.name}/>}</StockSection>
        </>:<ActivityIndicator/>}
      {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
    </KeyboardAwareFormScroll>
    {!wide && actions ? <StockFooter>{actions}</StockFooter> : null}
    <Sheet visible={reviewDrafts} title="Review draft receipts" onClose={()=>setReviewDrafts(false)}>
      <Text>Select a receipt. Other drafts will not be submitted or deleted.</Text>
      {t?.receipts.filter(p=>p.docstatus===0&&!p.has_other_warehouses).map(p=><List.Item key={p.name} title={p.name} description="Draft" onPress={()=>{setReviewDrafts(false);report("");open(p.name)}}/>)}
    </Sheet>
  </SafeAreaView>;
}
