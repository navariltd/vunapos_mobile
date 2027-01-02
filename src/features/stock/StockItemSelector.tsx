import { useCallback, useEffect, useRef, useState } from "react";
import { useStockCatalogue } from "./useStockCatalogue";
import { useCatalogueSearchKeyboard } from "@/features/pos/hooks/useCatalogueSearchKeyboard";
import { BackHandler, View, useWindowDimensions } from "react-native";
import { Button, IconButton, Text } from "react-native-paper";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { PosItemSearch } from "@/features/pos/components/PosItemSearch";
import { PosItemCard } from "@/features/pos/components/PosItemCard";
import { PosItemListRow } from "@/features/pos/components/PosItemListRow";
import { PosSellingWorkspace } from "@/features/pos/components/PosSellingWorkspace";
import { PosCartDrawer } from "@/features/pos/components/PosCartDrawer";
import { PosCartBody, PosCartFooter } from "@/features/pos/components/PosCartLayout";
import { PosBarcodeScannerModal } from "@/features/pos/components/PosBarcodeScannerModal";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { spacing } from "@/theme/tokens";
import { StockItemRow } from "./StockItemRow";
import { code, type Item, type Line } from "./model";
import type { Read } from "./StockLauncher";

/** A temporary selection, deliberately independent of both the sale and parent form. */
export function StockItemSelector({ title, warehouse, request, inward, initial, other, read, currency,
  manual, repack, single, onCancel, onConfirm }: {
  title:string; warehouse:string; request:boolean; inward:boolean; initial:Line[]; other:Line[];
  read:Read; currency:string; manual:boolean; repack:boolean; single:boolean;
  onCancel:()=>void; onConfirm:(rows:Line[])=>void;
}) {
  const [rows, update] = useState<Line[]>(()=>JSON.parse(JSON.stringify(initial)));
  const [query, search] = useState("");
  const { searchInputRef, dismissAfterAdd } = useCatalogueSearchKeyboard();
  const [error, fail] = useState("");
  const [cart, showCart] = useState(false), [scanning, scan] = useState(false);
  const [list, showList] = useState(false), [active, activate] = useState<string|null>(null);
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const palette = useSellingPalette();
  const {companyUrl} = useAppSession();
  const {width} = useWindowDimensions();
  const wide = width >= 1280;
  const scope = JSON.stringify([warehouse, request, query]);
  const fetchPage=useCallback((start:number,page_length:number,signal:AbortSignal)=>
    read<Item[]>(request?"catalogue":"stock_entry_items",{query,...(!request&&{warehouse}),start:String(start),page_length:String(page_length)},signal),[read,request,query,warehouse]);
  const catalogue=useStockCatalogue(scope,fetchPage);
  useEffect(()=>{
    const sub=BackHandler.addEventListener("hardwareBackPress",()=>{
      if(busy)return true;
      if(scanning)scan(false);else if(cart)showCart(false);else onCancel();
      return true;
    });
    return ()=>sub.remove();
  },[busy,scanning,cart,onCancel]);
  function add(item:Item, unit=item.stock_uom) {
    if(other.some(row=>code(row.item)===code(item)))return "This item is already in the other section.";
    const existing=rows.find(row=>code(row.item)===code(item));
    if(existing && existing.uom!==unit)return "This item is already listed in another unit. Edit its row instead.";
    if(single && rows.length && !existing)return "Choose one finished item.";
    const dismissSearch = dismissAfterAdd();
    update(current=>existing?current.map(row=>code(row.item)===code(item)?{...row,qty:String(Number(row.qty)+1),tracking:undefined}:row):[...current,{item,uom:unit,qty:"1",rate:""}]);
    fail("");dismissSearch();return null;
  }
  async function barcode(value:string) {
    if(lock.current)return "Please wait for the current scan.";
    lock.current=true;wait(true);
    try {
      if(request){const found=await read<{item:Item;uom:string|null}>("scan_request_item",{barcode:value});return add(found.item,found.uom||found.item.stock_uom);}
      const matches=await read<Item[]>("stock_entry_items",{warehouse,query:value});
      const item=matches.find(item=>code(item)===value) ?? (matches.length===1?matches[0]:undefined);
      return item?add(item):"No unique stock item matches this barcode.";
    } catch(e){return e instanceof Error?e.message:"Could not scan this item.";}
    finally{lock.current=false;wait(false);}
  }
  function confirm(){
    if(rows.some(row=>!Number.isFinite(Number(row.qty))||Number(row.qty)<=0)){fail("Enter a positive quantity for each item.");return;}
    onConfirm(rows);
  }
  const cartContent=<>
    <PosCartBody>
      {!rows.length && <Text style={{color:palette.onSurfaceMuted,padding:spacing.md}}>Select a product or scan a barcode to begin.</Text>}
      {rows.map((row,i)=><StockItemRow key={code(row.item)} row={row} warehouse={warehouse} request={request} inward={inward}
        currency={currency} manual={manual || (repack && rows.length>1)} expanded={active===code(row.item)}
        toggle={()=>activate(active===code(row.item)?null:code(row.item))}
        change={patch=>update(current=>current.map((line,index)=>index===i?{...line,...patch}:line))}
        remove={()=>update(current=>current.filter((_,index)=>index!==i))}/>)}
    </PosCartBody>
    <PosCartFooter>
      {error && <Text accessibilityRole="alert" style={{color:palette.error}}>{error}</Text>}
      <Button mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary} disabled={busy} onPress={confirm}>Confirm items</Button>
    </PosCartFooter>
  </>;
  const {items}=catalogue;
  return <View style={{flex:1,backgroundColor:palette.background}}>
    <View style={{flexDirection:"row",alignItems:"center",borderBottomWidth:1,borderColor:palette.border}}>
      <IconButton icon="arrow-left" accessibilityLabel="Cancel item selection" disabled={busy} onPress={onCancel}/>
      <View style={{flex:1}}><Text variant="titleMedium">{title}</Text><Text variant="bodySmall">{warehouse}</Text></View>
      <IconButton icon={list?"view-grid-outline":"format-list-bulleted"} accessibilityLabel={list?"Grid view":"List view"} onPress={()=>showList(!list)}/>
    </View>
    <View style={{flex:1,flexDirection:"row"}}>
      <View style={{flex:1}}>
        <PosItemSearch inputRef={searchInputRef} compact value={query} onChangeText={search} onSubmit={()=>{if(query.trim())void barcode(query.trim()).then(error=>fail(error||""));}} onScanBarcode={()=>scan(true)} scanDisabled={busy}/>
        {error && !cart && <Text accessibilityRole="alert" style={{color:palette.error,padding:spacing.sm}}>{error}</Text>}
        <PosSellingWorkspace data={items.map(item=>({...item,item_code:code(item),is_stock_item:true}))}
          columns={list?1:width>=800?3:2} cartItemCount={rows.length} onOpenCart={wide?undefined:()=>showCart(true)} extraData={[busy,list]}
          onEndReached={()=>{if(!catalogue.error)catalogue.loadMore();}} onEndReachedThreshold={0.5}
          ListEmptyComponent={!catalogue.loading&&!catalogue.error?<Text style={{padding:spacing.md}}>No matching stock items.</Text>:null}
          ListFooterComponent={<View style={{padding:spacing.md}}>
            {!!catalogue.error && <Text accessibilityRole="alert" style={{color:palette.error}}>{catalogue.error}</Text>}
            {catalogue.loading?<Text>Loading items…</Text>:(catalogue.hasMore||catalogue.error)?<Button onPress={catalogue.loadMore}>{catalogue.error?"Retry":"Load more"}</Button>:null}
          </View>}
          renderItem={({item})=>{
            const props={item,currency,hidePricing:true,ignoreStock:true,isAdding:busy,onAdd:()=>{const error=add(item);if(error)fail(error);}};
            let imageUrl:string|null=null;
            try{if(item.image && companyUrl)imageUrl=new URL(item.image,companyUrl+"/").toString();}catch{/* Invalid images remain neutral. */}
            return list?<PosItemListRow {...props}/>:<PosItemCard {...props} imageUrl={imageUrl}/>;
          }}/>
      </View>
      {wide && <View style={{width:420,borderLeftWidth:1,borderColor:palette.border}}><Text variant="titleMedium" style={{padding:spacing.md}}>Cart · {rows.length} lines</Text>{cartContent}</View>}
    </View>
    {!wide && cart && <PosCartDrawer lines={rows.length} onClose={()=>showCart(false)}>{cartContent}</PosCartDrawer>}
    {scanning && <PosBarcodeScannerModal visible onClose={()=>{if(!busy)scan(false);}} onScan={barcode}/>}
  </View>;
}
