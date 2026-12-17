export type Part = {batch_no?:string|null;serial_no?:string|null;qty:number};
export type TransitItem = {name:string;item_code:string;item_name:string;remaining_qty:number;stock_uom:string;
  qty?:number;stock_qty?:number;received_qty?:number;source_warehouse?:string;transit_warehouse?:string;batch_no?:string;serial_no?:string;
  uom?:string;conversion_factor?:number;whole_uom?:boolean;
  whole_stock_uom?:boolean;qty_precision?:number;stock_precision?:number;tracking?:Part[];partial_tracking_restricted?:boolean};
export type Transfer = {name:string;warehouse:string;status:string;fingerprint:string|null;items:TransitItem[];
  posting_date?:string;from_warehouse?:string;to_warehouse?:string;company?:string;owner?:string;remarks?:string;
  receipts:{name:string;docstatus:number;has_other_warehouses:boolean}[]};
export type Receipt = {name:string;docstatus:number;review:string;blocking_reason?:string;inspection_messages:string[];
  posting_date?:string;warehouse?:string;company?:string;owner?:string;
  can_submit:boolean;has_other_warehouses:boolean;workflow?:{name?:string;state:string;actions:{action:string;next_state:string}[]};
  items:{name:string;item_code:string;item_name:string;qty:number;uom:string;stock_qty?:number;stock_uom?:string;source_warehouse?:string;batch_no?:string;serial_no?:string;inspection?:{
    required:boolean;blocked:boolean;status:string;view_url?:string|null;create_url?:string|null;
  }}[]};
// Transit and tracking quantities are stock units; the receipt may retain the
// dispatch unit only when it can represent the selected stock quantity exactly.
export function receiptUnit(i:TransitItem, stock=i.remaining_qty) {
  if(!i.uom || i.uom===i.stock_uom)return i.stock_uom;
  const factor=i.conversion_factor;
  if(!factor || !Number.isFinite(factor) || factor<=0)throw Error("Invalid unit conversion for "+i.item_code+".");
  const qty=stock/factor, rounded=Number(qty.toFixed(i.qty_precision??6));
  return (i.whole_uom&&!Number.isInteger(rounded)) ||
    Number((rounded*factor).toFixed(i.stock_precision??6))!==stock ? i.stock_uom : i.uom;
}
export function receiptFactor(i:TransitItem, unit:string) {
  if(unit===i.stock_uom)return 1;
  if(unit!==i.uom || !i.conversion_factor || !Number.isFinite(i.conversion_factor) || i.conversion_factor<=0)
    throw Error("Invalid unit conversion for "+i.item_code+".");
  return i.conversion_factor;
}
export function convertReceiptInput(i:TransitItem, value:string, from:string, to:string) {
  if(!value.trim())return "";
  const stock=Number((Number(value)*receiptFactor(i,from)).toFixed(i.stock_precision??6));
  const qty=Number((stock/receiptFactor(i,to)).toFixed(i.qty_precision??6));
  // Do not silently lose units when changing to an insufficiently precise UOM.
  return Number.isFinite(qty)&&Number((qty*receiptFactor(i,to)).toFixed(i.stock_precision??6))===stock?String(qty):"";
}
export function receiptEditLimit(i:TransitItem, value:string, unit:string, parts?:string[]) {
  const stock=Number((parts ? parts.reduce((total,v)=>total+Number(v||0),0) : Number(value||0)*receiptFactor(i,unit)).toFixed(i.stock_precision??6));
  if(stock>i.remaining_qty)return `Only ${i.remaining_qty} ${i.stock_uom} remain in this transfer.`;
  if(parts)for(let index=0;index<parts.length;index++){
    const part=i.tracking?.[index];
    if(part && Number(parts[index])>part.qty)return `Only ${part.qty} ${i.stock_uom} are available for this ${part.serial_no?"serial number":"batch"}.`;
  }
  return "";
}
export function receiptQuantities(items:TransitItem[], amounts:Record<string,string>, parts:Record<string,string[]>, units:Record<string,string>={}) {
  const quantities=items.filter(i=>i.remaining_qty>0).map(i=>{
    const tracked=i.tracking?.length;
    const allocations=tracked?i.tracking!.map((p,j)=>({...p,qty:Number(parts[i.name]?.[j]||0)})).filter((p,j)=>{
      if(!Number.isFinite(p.qty)||p.qty<0||p.qty>i.tracking![j].qty||(p.serial_no && p.qty!==0 && p.qty!==1))
        throw Error("Check the allocation for "+i.item_code+".");
      return p.qty>0;
    }):undefined;
    const allocated=allocations?Number(allocations.reduce((sum,p)=>sum+p.qty,0).toFixed(i.stock_precision??6)):undefined;
    const uom=allocated!==undefined?receiptUnit(i,allocated):(units[i.name]??receiptUnit(i));
    const factor=receiptFactor(i,uom);
    const qty=allocated!==undefined?Number((allocated/factor).toFixed(i.qty_precision??6)):Number(amounts[i.name]||0);
    const stock=Number((qty*factor).toFixed(i.stock_precision??6));
    if(!Number.isFinite(qty)||qty<0||stock>i.remaining_qty||qty!==Number(qty.toFixed(i.qty_precision??6))||
       (qty>0&&stock<=0)||(allocated!==undefined&&stock!==allocated)||
       ((uom===i.stock_uom?i.whole_stock_uom:i.whole_uom)&&!Number.isInteger(qty))||
       (i.whole_stock_uom&&!Number.isInteger(stock))||(!tracked&&i.partial_tracking_restricted&&stock>0&&stock!==i.remaining_qty))
      throw Error("Check the accepted quantity for "+i.item_code+".");
    return {source_row:i.name,qty,uom,...(allocations?{allocations}:{})};
  }).filter(i=>i.qty>0);
  if(!quantities.length)throw Error("Enter the quantity actually received for at least one item.");
  return quantities;
}
export type ReceiveCommand = {stock_entry:string;review:string;request_key:string;quantities:ReturnType<typeof receiptQuantities>;save_draft?:boolean};
