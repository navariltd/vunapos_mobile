import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { ActivityIndicator, Button, IconButton, Text } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppearance } from "@/theme/AppearanceProvider";
import { ReturnRequests } from "@/features/returns/ReturnRequests";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { spacing } from "@/theme/tokens";
import { Editor, useStockAccess } from "./StockLauncher";
import { entryDraft, requestDraft, type Draft, type EntryEditor, type Form, type RequestEditor } from "./stockDraft";
import { StockActions, StockFooter, StockRefreshMenu, StockRoute, StockSection, StockValue, StockStatus, StockItems, stockDate, stockItemHeading } from "./StockDocumentUi";

import { requiresWorkflowConfirmation } from "./workflowConfirmation";
type Transition = {action:string;next_state:string;next_docstatus?:number|null};
type State = {name:string;docstatus:number;modified:string;status?:string;workflow?:{name?:string;state:string;actions:Transition[]}|null};
type Item = {item_name?:string;item_code:string;qty:number;uom:string;s_warehouse?:string;t_warehouse?:string;stock_qty?:number;transfer_qty?:number;stock_uom?:string;is_finished_item?:number;is_scrap_item?:number;
  batch_no?:string;serial_no?:string;
  tracking?:{batch_no?:string;serial_no?:string;qty:number}[]};
type Details = {items:Item[];notes?:string;remarks?:string;required_by?:string;stock_entry_type?:string;can_submit?:boolean;has_other_warehouses?:boolean;can_edit?:boolean;editor?:EntryEditor;
  purpose?:string;company?:string;owner?:string;posting_date?:string;transaction_date?:string;transfers?:{name:string;posting_date:string}[]};
type Request = Details & {result:State};
type Entry = Details & State;

export function StockDocumentScreen({profile,kind,name,close,autoEdit=false}:{profile:string;kind:string;name:string;close:()=>void;autoEdit?:boolean}) {
  const {cap,read,write,isOnline,error:accessError,retry:retryAccess}=useStockAccess(profile);
  const entry=kind==="entry";
  const allowed=entry?cap?.can_view_entries:kind==="request" && cap?.can_view_requests;
  const [version,reload]=useState(0);
  const [result,setResult]=useState<{version:number;doc?:Details;state?:State;error?:string}>();
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [draft,setDraft]=useState<Draft|null>(null);
  const locked=useRef(false);
  const {palette}=useAppearance();
  const sellingPalette=useSellingPalette();
  const wide=useWindowDimensions().width>=1024;
  useEffect(()=>{
    if (!allowed || !isOnline || !name) return;
    const ac=new AbortController();
    const load=async()=>{
      if(entry){const doc=await read<Entry>("pos_stock_entry_details",{name},ac.signal);return {doc,state:doc}}
      const doc=await read<Request>("request_details",{name},ac.signal);return {doc,state:doc.result};
    };
    void load().then(({doc,state})=>{if(!ac.signal.aborted)setResult({version,doc,state})})
      .catch(e=>{if(!ac.signal.aborted)setResult({version,error:e instanceof Error?e.message:"Could not load document."})});
    return ()=>ac.abort();
  },[allowed,isOnline,entry,name,version,read]);
  const current=result?.version===version?result:undefined;
  const doc=current?.doc,state=current?.state;
  const sources=[...new Set(doc?.items.map(i=>i.s_warehouse).filter(Boolean))];
  const destinations=[...new Set(doc?.items.map(i=>i.t_warehouse).filter(Boolean))];
  const source=sources.length===1?sources[0]:undefined, destination=destinations.length===1?destinations[0]:undefined;
  const groups=new Map<string,Item[]>();
  doc?.items.forEach(item=>{const heading=entry?stockItemHeading(doc.purpose,item):"Requested items";groups.set(heading,[...(groups.get(heading)||[]),item])});
  async function edit() {
    if(locked.current || !doc || state?.docstatus!==0) return;
    locked.current=true;setBusy(true);setNotice("");
    try {
      if(entry && doc.editor) setDraft(entryDraft(doc.editor,await read<Form>("stock_entry_form",{name})));
      else if(!entry && doc.can_edit) setDraft(requestDraft(await read<RequestEditor>("request_draft",{name})));
    } catch(e){setNotice(e instanceof Error?e.message:"Could not open draft.")}
    finally {locked.current=false;setBusy(false)}
  }
  const initialEdit = useRef(false);
  useEffect(()=>{
    if(autoEdit && doc?.editor && !initialEdit.current){
      initialEdit.current=true;
      void edit();
    }
  });
  function confirm(action?:Transition) {
    if(!state || !doc || busy || locked.current) return;
    const title=action?.action || "Submit";
    const execute=async()=>{
        if(locked.current)return;
        locked.current=true;setBusy(true);setNotice("");
        try {
          const method=action?(entry?"stock_entry_workflow_action":"request_workflow_action"):(entry?"submit_stock_entry":"submit_request");
          await write(method,{name,modified:state.modified,...(action?{action:action.action}:{})});
        } catch(e) {setNotice(e instanceof Error?e.message:"Action not confirmed. Check the current document before retrying.")}
        finally {reload(v=>v+1);locked.current=false;setBusy(false)}
      };
    if(action && !requiresWorkflowConfirmation(action)) {void execute();return;}
    Alert.alert(title+" "+name+"?",action?"Next state: "+action.next_state:entry?"This posts the stock movement.":"This submits the material request.",[
      {text:"Cancel",style:"cancel"},{text:title,onPress:execute}]);
  }
  if(draft && cap && allowed) return <SafeAreaView style={{flex:1,backgroundColor:palette.background}}>
    <Editor profile={profile} draft={draft} mode={entry?"entry":"request"} cap={cap} read={read} write={write}
      close={()=>{setDraft(null);reload(v=>v+1)}}/>
  </SafeAreaView>;
  const actions=doc && state && isOnline && (state.workflow?.actions.length || (state.docstatus===0 && (doc.editor || doc.can_edit || (!state.workflow && doc.can_submit)))) ? <>
    {state.docstatus===0 && (entry?!!doc.editor:doc.can_edit) && <Button mode="outlined" textColor={sellingPalette.onSurface} disabled={busy} onPress={edit}>Edit</Button>}
    {state.workflow ? <StockActions actions={state.workflow.actions} disabled={busy} onChoose={confirm}/> : state.docstatus===0 && doc.can_submit && <Button mode="contained" buttonColor={sellingPalette.primary} textColor={sellingPalette.onPrimary} disabled={busy} onPress={()=>confirm()}>Submit</Button>}
  </> : null;
  return <SafeAreaView style={{flex:1,backgroundColor:sellingPalette.surface}}>
    <View style={{flexDirection:"row",alignItems:"center",borderBottomWidth:1,borderColor:palette.borderSubtle}}>
      <IconButton icon="arrow-left" accessibilityLabel="Back to stock" disabled={busy} onPress={close}/>
      <View style={{flex:1,paddingVertical:spacing.sm}}><Text accessibilityRole="header" variant="titleMedium">{name}</Text>
        <Text variant="bodySmall">{doc?.stock_entry_type || (entry?"Stock entry":"Material request")} · {stockDate(doc?.posting_date || doc?.transaction_date)}</Text></View>
      <StockRefreshMenu disabled={busy} onRefresh={()=>reload(v=>v+1)}/>
      {wide && <View style={{flexDirection:"row",gap:8}}>{actions}</View>}
    </View>
    <ScrollView contentContainerStyle={{padding:spacing.md,gap:spacing.sm}}>
      {!isOnline?<Text>Reconnect to view this document.</Text>:accessError?<><Text>{accessError}</Text><Button onPress={retryAccess}>Retry</Button></>:
        cap && (!allowed || !name)?<Text>This document is not available for this profile.</Text>:
        current?.error?<><Text>{current.error}</Text><Button onPress={()=>reload(v=>v+1)}>Retry</Button></>:
        !doc || !state?<ActivityIndicator/>:<>
          <StockStatus label={state.workflow?.state || state.status || (state.docstatus===1?"Submitted":state.docstatus===2?"Cancelled":"Draft")} workflow={!!state.workflow}/>
          <StockRoute source={source} destination={entry?destination:cap?.warehouse}/>
          {!!doc.required_by && <StockValue label="Required by" value={stockDate(doc.required_by)}/>}
          {doc.has_other_warehouses && <Text>Only items for this warehouse are shown.</Text>}
          {[...groups].map(([heading,items])=><StockSection key={heading} title={heading}><StockItems columns={["Item","Quantity"]} rows={items.map(r=>[<View key="identity" style={{gap:4}}>
            <Text variant="titleSmall">{r.item_name || r.item_code}</Text>
            <Text variant="bodySmall">{r.item_code}</Text>
            {!!(r.batch_no || r.serial_no) && <Text variant="bodySmall">{[r.batch_no && `Batch: ${r.batch_no}`,r.serial_no && `Serial: ${r.serial_no}`].filter(Boolean).join(" · ")}</Text>}
            {!!r.s_warehouse && r.s_warehouse!==source && <Text>From: {r.s_warehouse}</Text>}
            {!!r.t_warehouse && r.t_warehouse!==destination && <Text>To: {r.t_warehouse}</Text>}
            {r.tracking?.map((t,j)=><Text variant="bodySmall" key={j}>{[t.batch_no,t.serial_no].filter(Boolean).join(" · ")} × {t.qty}</Text>)}
          </View>,<View key="quantity"><Text style={{fontVariant:["tabular-nums"]}}>{r.qty} {r.uom}</Text>{(r.stock_qty ?? r.transfer_qty)!=null && <Text variant="bodySmall">Stock equivalent: {r.stock_qty ?? r.transfer_qty} {r.stock_uom}</Text>}</View>])}/></StockSection>)}
          {!!doc.transfers?.length && <StockSection title="Linked stock transfers">{doc.transfers.map(transfer=><Button key={transfer.name} textColor={sellingPalette.primary} disabled={!cap?.can_receive} onPress={()=>router.push({pathname:"/stock-document",params:{kind:"transit",name:transfer.name}})}>{transfer.name} · {stockDate(transfer.posting_date)}</Button>)}</StockSection>}
          {!!(doc.notes || doc.remarks) && <Text>{doc.notes || doc.remarks}</Text>}
          {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
          {entry && state.docstatus === 1 && <ReturnRequests profile={profile} context="Depot" sourceDoctype="Stock Entry" sourceName={name} />}
          <StockSection title="Additional information" expandable><StockValue label="Company" value={doc.company}/><StockValue label="Created by" value={doc.owner}/>{state.workflow && <StockValue label="Workflow" value={state.workflow.name}/>}</StockSection>
        </>}
    </ScrollView>
    {!wide && actions ? <StockFooter>{actions}</StockFooter> : null}
  </SafeAreaView>;
}
