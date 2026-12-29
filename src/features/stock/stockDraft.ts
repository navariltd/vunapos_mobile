import type { Allocation, Choice, Item, Line } from "./model";

export type Form = { choices: Choice[]; warehouses: string[]; currency: string };
type EntryLine = Item & {qty:string;uom:string;manual?:string|null;extra?:Record<string,string>;tracking?:{qty:number;batch_no?:string;serial_no?:string}[]};
export type EntryEditor = {mapped_return?:boolean;name:string;modified:string;type:string;source:string;target:string;inputs:EntryLine[];outputs:EntryLine[];values:{remarks?:string}};
export type RequestEditor = {name:string;modified:string;lines:{item:Item;qty:number;uom:string}[];notes:string;requiredBy:string;workflow?:string;submitAllowed:boolean};
export type Draft = {mapped_return?:boolean;name:string;modified:string;inputs:Line[];outputs:Line[];source?:string;target?:string;choice?:Choice;form?:Form;notes:string;date?:string;submitRequest?:boolean};

export function entryDraft(doc:EntryEditor,form:Form):Draft {
  const choice=form.choices.find(c=>c.name===doc.type && c.layout);
  if (!choice) throw Error("This stock entry type cannot be edited in the POS.");
  function line({qty,uom,manual,extra,tracking,...item}:EntryLine):Line {
    const parts:Allocation[]|undefined=tracking?.map(p=>({...p,qty:String(p.qty)}));
    return {item,qty:String(qty),uom,rate:manual??"",extra,tracking:parts?.length?parts:undefined};
  }
  return {mapped_return:doc.mapped_return,name:doc.name,modified:doc.modified,source:doc.source,target:doc.target,choice,form,
    inputs:doc.inputs.map(line),outputs:doc.outputs.map(line),notes:doc.values.remarks??""};
}
export function requestDraft(doc:RequestEditor):Draft {
  return {name:doc.name,modified:doc.modified,inputs:doc.lines.map(r=>({...r,qty:String(r.qty),rate:""})),
    outputs:[],notes:doc.notes,date:doc.requiredBy,submitRequest:!doc.workflow && doc.submitAllowed};
}
