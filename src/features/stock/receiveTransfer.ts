export type Part = {batch_no?:string|null;serial_no?:string|null;qty:number};
export type TransitItem = {name:string;item_code:string;item_name:string;remaining_qty:number;stock_uom:string;
  whole_stock_uom?:boolean;qty_precision?:number;stock_precision?:number;tracking?:Part[];partial_tracking_restricted?:boolean};
export type Transfer = {name:string;warehouse:string;status:string;fingerprint:string|null;items:TransitItem[];
  receipts:{name:string;docstatus:number;has_other_warehouses:boolean}[]};
export type Receipt = {name:string;docstatus:number;review:string;blocking_reason?:string;inspection_messages:string[];
  can_submit:boolean;has_other_warehouses:boolean;workflow?:{state:string;actions:{action:string;next_state:string}[]};
  items:{name:string;item_code:string;item_name:string;qty:number;uom:string;inspection?:{
    required:boolean;blocked:boolean;status:string;view_url?:string|null;create_url?:string|null;
  }}[]};
export function receiptQuantities(items:TransitItem[], amounts:Record<string,string>, parts:Record<string,string[]>) {
  const quantities=items.filter(i=>i.remaining_qty>0).map(i=>{
    const tracked=i.tracking?.length;
    const allocations=tracked?i.tracking!.map((p,j)=>({...p,qty:Number(parts[i.name]?.[j]||0)})).filter((p,j)=>{
      if(!Number.isFinite(p.qty)||p.qty<0||p.qty>i.tracking![j].qty||(p.serial_no && p.qty!==0 && p.qty!==1))
        throw Error("Check the allocation for "+i.item_code+".");
      return p.qty>0;
    }):undefined;
    const qty=allocations?Number(allocations.reduce((sum,p)=>sum+p.qty,0).toFixed(i.stock_precision??6)):Number(amounts[i.name]||0);
    if(!Number.isFinite(qty)||qty<0||qty>i.remaining_qty||qty!==Number(qty.toFixed(Math.min(i.qty_precision??6,i.stock_precision??6)))||
       (i.whole_stock_uom&&!Number.isInteger(qty))||(!tracked&&i.partial_tracking_restricted&&qty>0&&qty!==i.remaining_qty))
      throw Error("Check the accepted quantity for "+i.item_code+".");
    return {source_row:i.name,qty,uom:i.stock_uom,...(allocations?{allocations}:{})};
  }).filter(i=>i.qty>0);
  if(!quantities.length)throw Error("Enter the quantity actually received for at least one item.");
  return quantities;
}
export type ReceiveCommand = {stock_entry:string;review:string;request_key:string;quantities:ReturnType<typeof receiptQuantities>};
