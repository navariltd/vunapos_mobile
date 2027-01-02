import {useEffect,useState,type Dispatch,type SetStateAction} from "react";
import {BackHandler,Pressable,View,useWindowDimensions} from "react-native";
import {Button,Icon,IconButton,List,Text,TextInput} from "react-native-paper";
import {SafeAreaView} from "react-native-safe-area-context";
import {ToastProvider,useToast} from "@/components/feedback/ToastProvider";
import {KeyboardAwareFormScroll} from "@/components/layout/KeyboardAwareFormScroll";
import {useValidationScroll} from "@/components/forms/useValidationScroll";
import {PosItemSearch} from "@/features/pos/components/PosItemSearch";
import {useCatalogueSearchKeyboard} from "@/features/pos/hooks/useCatalogueSearchKeyboard";
import {PosItemCard} from "@/features/pos/components/PosItemCard";
import {PosItemListRow} from "@/features/pos/components/PosItemListRow";
import {PosSellingWorkspace} from "@/features/pos/components/PosSellingWorkspace";
import {PosCartDrawer} from "@/features/pos/components/PosCartDrawer";
import {PosCartBody,PosCartFooter} from "@/features/pos/components/PosCartLayout";
import {PosBarcodeScannerModal} from "@/features/pos/components/PosBarcodeScannerModal";
import {QuantityStepper} from "@/features/pos/components/QuantityStepper";
import {Sheet} from "@/features/restaurant/components/Sheet";
import {useSellingPalette} from "@/theme/useSellingPalette";
import {StockFooter,StockItems} from "./StockDocumentUi";
import {convertReceiptInput,receiptEditLimit,receiptFactor,receiptQuantities,receiptUnit,type Transfer,type TransitItem} from "./receiveTransfer";

type Values=Record<string,string>;
type Parts=Record<string,string[]>;
type Setter<T>=Dispatch<SetStateAction<T>>;
type Selection={qty:Values;units:Values;parts:Parts;removed:Record<string,boolean>};
function initial(transfer:Transfer,qty:Values,units:Values,parts:Parts):Selection{
  const selected:Selection={qty:{...qty},units:{...units},parts:{...parts},removed:{}};
  const restore=Object.keys(qty).length>0||Object.keys(parts).length>0;
  for(const row of transfer.items.filter(row=>row.remaining_qty>0)){
    const unit=units[row.name]??receiptUnit(row);selected.units[row.name]=unit;
    if(!restore){selected.qty[row.name]=String(row.remaining_qty/receiptFactor(row,unit));if(row.tracking?.length)selected.parts[row.name]=row.tracking.map(part=>String(part.qty));}
    else if(row.tracking?.length){const stock=(parts[row.name]||[]).reduce((sum,v)=>sum+Number(v||0),0);selected.qty[row.name]=String(stock/receiptFactor(row,unit));selected.removed[row.name]=stock===0;}
    else selected.removed[row.name]=!Number(qty[row.name]);
  }
  return selected;
}
function selectionIssue(rows:TransitItem[],selection:Selection){
  try{
    for(const row of rows){
      if(selection.removed[row.name])continue;
      const qty=Number(selection.qty[row.name]);
      if(!Number.isFinite(qty)||qty<=0)return "Enter a positive quantity or remove the item.";
      if(row.tracking?.length){
        const stock=Number((qty*receiptFactor(row,selection.units[row.name])).toFixed(row.stock_precision??6));
        const allocated=Number((selection.parts[row.name]||[]).reduce((sum,v)=>sum+Number(v||0),0).toFixed(row.stock_precision??6));
        if(stock!==allocated)return `Select batches or serial numbers totalling ${stock} ${row.stock_uom} for ${row.item_name}.`;
      }
    }
    receiptQuantities(rows,selection.qty,selection.parts,selection.units);return "";
  }catch(error){return (error as Error).message;}
}

export function ReceiveStockForm({transfer,qty,setQty,units,setUnits,parts,setParts,busy,online,error,onBack,onReceive}:{
  transfer:Transfer;qty:Values;setQty:Setter<Values>;units:Values;setUnits:Setter<Values>;parts:Parts;setParts:Setter<Parts>;
  busy:boolean;online:boolean;error:string;onBack:()=>void;onReceive:()=>void;
}){
  const palette=useSellingPalette(),toast=useToast(),{width}=useWindowDimensions(),wide=width>=1280;
  const rows=transfer.items.filter(row=>row.remaining_qty>0);
  const [selection,setSelection]=useState(()=>initial(transfer,qty,units,parts));
  const [confirmed,setConfirmed]=useState<Selection|null>(null);
  const [review,setReview]=useState(false),[cart,setCart]=useState(false),[scanning,setScanning]=useState(false),[list,setList]=useState(false);
  const [query,setQuery]=useState("");
  const {searchInputRef,dismissAfterAdd}=useCatalogueSearchKeyboard();
  const count=rows.filter(row=>!selection.removed[row.name]).length;
  function cancel(){if(busy)return;setCart(false);if(confirmed){setSelection(JSON.parse(JSON.stringify(confirmed)));setReview(true);}else onBack();}
  useEffect(()=>{const sub=BackHandler.addEventListener("hardwareBackPress",()=>{if(busy)return true;if(scanning)setScanning(false);else if(cart)setCart(false);else if(review)onBack();else cancel();return true;});return ()=>sub.remove();});
  function restore(row:TransitItem){
    if(!selection.removed[row.name])return;
    const dismissSearch=dismissAfterAdd();
    const restored=initial({...transfer,items:[row]},{},{},{});
    setSelection(current=>({qty:{...current.qty,...restored.qty},units:{...current.units,...restored.units},parts:{...current.parts,...restored.parts},removed:{...current.removed,[row.name]:false}}));
    dismissSearch();
  }
  async function barcode(value:string){
    const matches=rows.filter(row=>row.item_code===value||row.serial_no?.split("\n").includes(value)||row.tracking?.some(part=>part.serial_no===value));
    if(matches.length!==1)return matches.length?"Multiple transfer lines match. Select the intended item.":"No transferred item matches this code or serial.";
    restore(matches[0]);return null;
  }
  function confirm(){
    const issue=selectionIssue(rows,selection);if(issue)return issue;
    setQty({...selection.qty});setUnits({...selection.units});setParts(JSON.parse(JSON.stringify(selection.parts)));
    setConfirmed(JSON.parse(JSON.stringify(selection)));setCart(false);setReview(true);return "";
  }
  if(review)return <SafeAreaView style={{flex:1,backgroundColor:palette.surface}}>
    <View style={{flexDirection:"row",alignItems:"center",borderBottomWidth:1,borderColor:palette.border}}>
      <IconButton icon="arrow-left" accessibilityLabel="Back to transfer" disabled={busy} onPress={onBack}/>
      <View style={{flex:1}}><Text variant="titleMedium">Receipt draft</Text><Text variant="bodySmall">{transfer.name}</Text></View><Button textColor={palette.primary} disabled={busy} onPress={()=>setReview(false)}>Edit items</Button>
    </View>
    <KeyboardAwareFormScroll contentContainerStyle={{padding:16,gap:12}}>
      <Text>{transfer.warehouse}</Text>
      <StockItems columns={["Item","Accepted"]} rows={rows.filter(row=>!selection.removed[row.name]).map(row=>[<View key="item"><Text variant="titleSmall">{row.item_name}</Text><Text variant="bodySmall">{row.item_code}</Text></View>,<Text key="qty" style={{fontVariant:["tabular-nums"]}}>{selection.qty[row.name]} {selection.units[row.name]}</Text>])}/>
      {!!error&&<Text accessibilityRole="alert" style={{color:palette.error}}>{error}</Text>}{!online&&<Text accessibilityRole="alert">Reconnect to save this receipt.</Text>}
    </KeyboardAwareFormScroll>
    <StockFooter><Button style={{flex:1}} mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary} loading={busy} disabled={busy||!online||!!selectionIssue(rows,selection)} onPress={onReceive}>Save</Button></StockFooter>
  </SafeAreaView>;
  const content=<ReceivingCart rows={rows} selection={selection} change={setSelection} busy={busy} confirm={confirm}/>;
  return <SafeAreaView style={{flex:1,backgroundColor:palette.background}}>
    <View style={{flexDirection:"row",alignItems:"center",borderBottomWidth:1,borderColor:palette.border}}>
      <IconButton icon="arrow-left" accessibilityLabel="Cancel item selection" disabled={busy} onPress={cancel}/>
      <View style={{flex:1}}><Text variant="titleMedium">Receive stock</Text><Text variant="bodySmall">{transfer.warehouse}</Text></View>
      <IconButton icon={list?"view-grid-outline":"format-list-bulleted"} accessibilityLabel={list?"Grid view":"List view"} onPress={()=>setList(!list)}/>
    </View>
    <View style={{flex:1,flexDirection:"row"}}><View style={{flex:1}}>
      <PosItemSearch inputRef={searchInputRef} compact placeholder="Search items" value={query} onChangeText={setQuery} onSubmit={()=>{if(query.trim())void barcode(query.trim()).then(issue=>{if(issue)toast.error(issue);});}} onScanBarcode={()=>setScanning(true)} scanDisabled={busy}/>
      <PosSellingWorkspace data={rows.filter(row=>[row.item_code,row.item_name].some(value=>value.toLowerCase().includes(query.toLowerCase()))).map(row=>({item_code:row.item_code,item_name:rows.filter(other=>other.item_code===row.item_code).length>1?`${row.item_name} · Line ${rows.indexOf(row)+1}`:row.item_name,stock_uom:row.stock_uom,actual_qty:row.remaining_qty,is_stock_item:true,stock_info_disabled:true,source:row}))}
        keyExtractor={item=>item.source.name} columns={list?1:width>=800?3:2} cartItemCount={count} onOpenCart={wide?undefined:()=>setCart(true)} extraData={[list,selection]}
        ListEmptyComponent={<Text style={{padding:16}}>No matching transferred items.</Text>}
        renderItem={({item})=>{const props={item,currency:"",hidePricing:true,ignoreStock:true,isAdding:busy,onAdd:()=>restore(item.source)};const columns=width>=800?3:2;return list?<PosItemListRow {...props}/>:<View style={{width:((wide?width-420:width)-32-8*(columns-1))/columns}}><PosItemCard {...props}/></View>;}}/>
    </View>{wide&&<View style={{width:420,borderLeftWidth:1,borderColor:palette.border}}><Text variant="titleMedium" style={{padding:16}}>Cart · {count} lines</Text>{content}</View>}</View>
    {!wide&&cart&&<PosCartDrawer lines={count} onClose={()=>setCart(false)}><ToastProvider>{content}</ToastProvider></PosCartDrawer>}
    {scanning&&<PosBarcodeScannerModal visible onClose={()=>setScanning(false)} onScan={barcode}/>}
  </SafeAreaView>;
}

function ReceivingCart({rows,selection,change,busy,confirm}:{rows:TransitItem[];selection:Selection;change:Setter<Selection>;busy:boolean;confirm:()=>string}){
  const palette=useSellingPalette(),toast=useToast();
  const [attempted,setAttempted]=useState(false);
  const validationScroll=useValidationScroll();
  const rowIssues=Object.fromEntries(rows.filter(row=>!selection.removed[row.name]).map(row=>[row.name,selectionIssue([row],selection)]));
  const [expanded,setExpanded]=useState<Record<string,boolean>>({}),[unitRow,setUnitRow]=useState<TransitItem|null>(null);
  function update(row:TransitItem,value:string,unit=selection.units[row.name],parts?:string[]){
    const limit=receiptEditLimit(row,value,unit,parts);if(limit){toast.error(limit,{dedupeKey:"receipt-limit-"+row.name});return;}
    change(current=>({...current,qty:{...current.qty,[row.name]:value},units:{...current.units,[row.name]:unit},parts:parts?{...current.parts,[row.name]:parts}:current.parts}));
  }
  function quantity(row:TransitItem,value:string){const unit=selection.units[row.name],stock=Number(value||0)*receiptFactor(row,unit);update(row,value,unit,row.tracking?.length===1&&!row.tracking[0].serial_no?[String(stock)]:undefined);}
  return <><PosCartBody scrollRef={validationScroll.scrollRef}>
    {!rows.some(row=>!selection.removed[row.name])&&<Text style={{padding:16,color:palette.onSurfaceMuted}}>Select a transferred item to receive.</Text>}
    {rows.filter(row=>!selection.removed[row.name]).map(row=>{
      const value=selection.qty[row.name]||"",unit=selection.units[row.name],stock=Number((Number(value||0)*receiptFactor(row,unit)).toFixed(row.stock_precision??6));
      const issue=attempted?rowIssues[row.name]:"";
      return <View key={row.name} ref={validationScroll.targetRef(row.name)} collapsable={false} style={{paddingVertical:8,borderBottomWidth:1,borderColor:palette.borderSubtle}}>
        <View style={{flexDirection:"row",alignItems:"flex-start"}}>
          <Pressable accessibilityRole="button" accessibilityLabel={"Expand "+row.item_name} accessibilityState={{expanded:!!expanded[row.name]}} onPress={()=>setExpanded(current=>({...current,[row.name]:!current[row.name]}))} style={{flex:1,flexDirection:"row",gap:8,minHeight:44}}>
            <View style={{flex:1}}><Text variant="titleSmall">{row.item_name}</Text><Text variant="bodySmall" style={{color:palette.onSurfaceMuted}}>{row.item_code}</Text></View>{!!row.tracking?.length&&<Icon source={expanded[row.name]?"chevron-up":"chevron-down"} size={18} color={palette.onSurfaceMuted}/>}
          </Pressable>
          <IconButton icon="trash-can-outline" size={18} iconColor={palette.error} style={{width:44,height:44,margin:0}} accessibilityLabel={"Remove "+row.item_name} disabled={busy} onPress={()=>change(current=>({...current,removed:{...current.removed,[row.name]:true},qty:{...current.qty,[row.name]:"0"},parts:{...current.parts,[row.name]:(row.tracking||[]).map(()=>"0")}}))}/>
        </View>
        <View style={{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:8,paddingTop:8}}>
          <QuantityStepper name={row.item_name} value={value} error={issue} disabled={busy} decreaseDisabled={Number(value)<=1} onChangeText={next=>quantity(row,next)} onDecrease={()=>quantity(row,String(Number(value)-1))} onIncrease={()=>quantity(row,String(Number(value)+1))}/>
          {row.uom&&row.uom!==row.stock_uom?<Button mode="outlined" compact icon="chevron-down" textColor={palette.onSurface} contentStyle={{flexDirection:"row-reverse",minHeight:44}} accessibilityLabel={"Change unit: "+unit} disabled={busy} onPress={()=>setUnitRow(row)}>{unit}</Button>:<Text variant="bodySmall">{unit}</Text>}
          <View style={{marginLeft:"auto"}}><Text variant="bodySmall" style={{color:palette.onSurfaceMuted,textAlign:"right",fontVariant:["tabular-nums"]}}>In transit: {row.remaining_qty} {row.stock_uom}</Text><Text variant="bodySmall" style={{color:palette.onSurfaceMuted,textAlign:"right",fontVariant:["tabular-nums"]}}>Remaining: {Number((row.remaining_qty-stock).toFixed(row.stock_precision??6))} {row.stock_uom}</Text></View>
        </View>
        {!!issue&&<Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{color:palette.error,fontSize:12,marginTop:4}}>{issue}</Text>}
        {expanded[row.name]&&!!row.tracking?.length&&<View style={{padding:12,gap:8,marginTop:12,borderRadius:8,backgroundColor:palette.surfaceContainer}}>{row.tracking.map((part,index)=><View key={index} style={{flexDirection:"row",alignItems:"center",gap:8}}>
          <Text variant="bodySmall" style={{flex:1}}>{part.serial_no?"Serial: "+part.serial_no:"Batch: "+part.batch_no}{part.serial_no&&part.batch_no?" · "+part.batch_no:""}</Text>
          <TextInput mode="outlined" dense error={!!issue} activeOutlineColor={palette.primary} style={{width:96}} label={"Max "+part.qty} accessibilityLabel={"Accepted quantity from "+(part.serial_no||part.batch_no)} accessibilityHint={issue || undefined} keyboardType="decimal-pad" disabled={busy} value={selection.parts[row.name]?.[index]??""} onChangeText={next=>{const allocations=[...(selection.parts[row.name]||[])];allocations[index]=next;const total=Number(allocations.reduce((sum,v)=>sum+Number(v||0),0).toFixed(row.stock_precision??6));update(row,String(total),row.stock_uom,allocations);}}/>
        </View>)}</View>}
      </View>;
    })}
  </PosCartBody><PosCartFooter><Button style={{marginTop:12}} mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary} disabled={busy} onPress={()=>{setAttempted(true);const issue=confirm();if(issue){const first=rows.find(row=>rowIssues[row.name]);if(first){setExpanded(current=>({...current,[first.name]:true}));validationScroll.reveal(first.name);}else toast.error(issue);}}}>Confirm items</Button></PosCartFooter>
    {unitRow&&<Sheet visible title="Select unit" onClose={()=>setUnitRow(null)}>{[unitRow.uom!,unitRow.stock_uom].map(unit=><List.Item key={unit} title={unit} onPress={()=>{const next=convertReceiptInput(unitRow,selection.qty[unitRow.name],selection.units[unitRow.name],unit);if(!next){toast.error("This quantity cannot be represented in that unit.");return;}update(unitRow,next,unit);setUnitRow(null);}}/>)}</Sheet>}
  </>;
}
