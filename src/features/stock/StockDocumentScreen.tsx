import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { ActivityIndicator, Button, IconButton, Text } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing } from "@/theme/tokens";
import { Editor, useStockAccess } from "./StockLauncher";
import { entryDraft, requestDraft, type Draft, type EntryEditor, type Form, type RequestEditor } from "./stockDraft";

type Transition = {action:string;next_state:string};
type State = {name:string;docstatus:number;modified:string;status?:string;workflow?:{state:string;actions:Transition[]}|null};
type Item = {item_name?:string;item_code:string;qty:number;uom:string;s_warehouse?:string;t_warehouse?:string;
  tracking?:{batch_no?:string;serial_no?:string;qty:number}[]};
type Details = {items:Item[];notes?:string;remarks?:string;required_by?:string;stock_entry_type?:string;can_submit?:boolean;has_other_warehouses?:boolean;can_edit?:boolean;editor?:EntryEditor};
type Request = Details & {result:State};
type Entry = Details & State;

export function StockDocumentScreen({profile,kind,name,close}:{profile:string;kind:string;name:string;close:()=>void}) {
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
  async function edit() {
    if(locked.current || !doc || state?.docstatus!==0) return;
    locked.current=true;setBusy(true);setNotice("");
    try {
      if(entry && doc.editor) setDraft(entryDraft(doc.editor,await read<Form>("stock_entry_form",{name})));
      else if(!entry && doc.can_edit) setDraft(requestDraft(await read<RequestEditor>("request_draft",{name})));
    } catch(e){setNotice(e instanceof Error?e.message:"Could not open draft.")}
    finally {locked.current=false;setBusy(false)}
  }
  function confirm(action?:Transition) {
    if(!state || !doc || busy || locked.current) return;
    const title=action?.action || "Submit";
    Alert.alert(title+" "+name+"?",action?"Next state: "+action.next_state:entry?"This posts the stock movement.":"This submits the material request.",[
      {text:"Cancel",style:"cancel"},{text:title,onPress:async()=>{
        if(locked.current)return;
        locked.current=true;setBusy(true);setNotice("");
        try {
          const method=action?(entry?"stock_entry_workflow_action":"request_workflow_action"):(entry?"submit_stock_entry":"submit_request");
          await write(method,{name,modified:state.modified,...(action?{action:action.action}:{})});
        } catch(e) {setNotice(e instanceof Error?e.message:"Action not confirmed. Check the current document before retrying.")}
        finally {reload(v=>v+1);locked.current=false;setBusy(false)}
      }}]);
  }
  if(draft && cap && allowed) return <SafeAreaView style={{flex:1,backgroundColor:palette.background}}>
    <Editor draft={draft} mode={entry?"entry":"request"} cap={cap} read={read} write={write}
      close={()=>{setDraft(null);reload(v=>v+1)}}/>
  </SafeAreaView>;
  return <SafeAreaView style={{flex:1,backgroundColor:palette.background}}>
    <View style={{flexDirection:"row",alignItems:"center",borderBottomWidth:1,borderColor:palette.borderSubtle}}>
      <IconButton icon="arrow-left" accessibilityLabel="Back to stock" onPress={close}/>
      <View style={{flex:1,paddingVertical:spacing.sm}}><Text accessibilityRole="header" variant="titleMedium">{name}</Text>
        <Text variant="bodySmall">{entry?"Stock entry":"Material request"} · {cap?.warehouse || profile}</Text></View>
    </View>
    <ScrollView contentContainerStyle={{padding:spacing.md,gap:spacing.sm}}>
      {!isOnline?<Text>Reconnect to view this document.</Text>:accessError?<><Text>{accessError}</Text><Button onPress={retryAccess}>Retry</Button></>:
        cap && (!allowed || !name)?<Text>This document is not available for this profile.</Text>:
        current?.error?<><Text>{current.error}</Text><Button onPress={()=>reload(v=>v+1)}>Retry</Button></>:
        !doc || !state?<ActivityIndicator/>:<>
          <Text variant="titleMedium">{[doc.stock_entry_type,state.workflow?.state || state.status || (state.docstatus===1?"Submitted":state.docstatus===2?"Cancelled":"Draft")].filter(Boolean).join(" · ")}</Text>
          {!!doc.required_by && <Text>Required by {doc.required_by}</Text>}
          <Text variant="titleMedium">Items ({doc.items.length})</Text>
          {doc.has_other_warehouses && <Text>Only items for this warehouse are shown.</Text>}
          {doc.items.map((r,i)=><View key={i} style={{paddingBottom:spacing.xs,borderBottomWidth:1,borderColor:palette.borderSubtle}}>
            <Text variant="titleSmall">{r.item_name || r.item_code}</Text>
            <Text>{r.item_code} · {r.qty} {r.uom}</Text>
            {!!r.s_warehouse && <Text>From: {r.s_warehouse}</Text>}
            {!!r.t_warehouse && <Text>To: {r.t_warehouse}</Text>}
            {r.tracking?.map((t,j)=><Text variant="bodySmall" key={j}>{[t.batch_no,t.serial_no].filter(Boolean).join(" · ")} × {t.qty}</Text>)}
          </View>)}
          {!!(doc.notes || doc.remarks) && <Text>{doc.notes || doc.remarks}</Text>}
          {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
          {state.docstatus===0 && (entry?!!doc.editor:doc.can_edit) && <Button mode="outlined" disabled={busy} onPress={edit}>Edit</Button>}
          {state.docstatus===0 && (state.workflow ? state.workflow.actions.map(t=>
            <Button key={t.action} mode="outlined" disabled={busy} onPress={()=>confirm(t)}>{t.action}</Button>):
            doc.can_submit && <Button mode="contained" disabled={busy} onPress={()=>confirm()}>Submit</Button>)}
        </>}
    </ScrollView>
  </SafeAreaView>;
}
