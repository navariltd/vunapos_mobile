import {Alert,Dimensions} from "react-native";
import {act,fireEvent,render} from "@testing-library/react-native";
import {TransferScreen} from "@/features/stock/TransferScreen";
import {receiptQuantities,receiptUnit,convertReceiptInput,receiptEditLimit,type TransitItem} from "@/features/stock/receiveTransfer";
import {useStockAccess} from "@/features/stock/StockLauncher";
import storage from "expo-sqlite/kv-store";
import {useSafeAreaInsets} from "react-native-safe-area-context";
jest.mock("react-native-safe-area-context",()=>require("react-native-safe-area-context/jest/mock").default);

jest.mock("@/features/stock/StockLauncher",()=>({useStockAccess:jest.fn()}));
jest.mock("expo-sqlite/kv-store",()=>({getItemSync:jest.fn(),setItemSync:jest.fn(),removeItemSync:jest.fn()}));
jest.mock("expo-font",()=>({...jest.requireActual("expo-font"),isLoaded:()=>true}));
const mockToastError=jest.fn();
jest.mock("@/components/feedback/ToastProvider",()=>({useToast:()=>({error:mockToastError}),ToastProvider:({children}:{children:React.ReactNode})=>children}));
const line:TransitItem={name:"row1",item_name:"Milk",item_code:"MILK",remaining_qty:12,stock_uom:"Pcs",whole_stock_uom:true};
const source={name:"OUT-1",warehouse:"Depot",status:"Awaiting receipt",fingerprint:"review-1",items:[line],receipts:[]};
const cartons={...line,uom:"Carton",conversion_factor:6,whole_uom:true};
it("retains cartons for full and partial receipts while validating stock units",()=>{
  expect(receiptQuantities([cartons],{row1:"2"},{})).toEqual([{source_row:"row1",qty:2,uom:"Carton"}]);
  expect(receiptQuantities([cartons],{row1:"1"},{})).toEqual([{source_row:"row1",qty:1,uom:"Carton"}]);
  expect(()=>receiptQuantities([cartons],{row1:"3"},{})).toThrow();
  expect(()=>receiptQuantities([cartons],{row1:"0.5"},{})).toThrow();
  expect(receiptUnit({...cartons,remaining_qty:5})).toBe("Pcs");
  expect(receiptQuantities([cartons],{row1:"5"},{},{row1:"Pcs"})).toEqual([{source_row:"row1",qty:5,uom:"Pcs"}]);
  expect(convertReceiptInput(cartons,"1","Carton","Pcs")).toBe("6");
  expect(convertReceiptInput({...cartons,qty_precision:0},"1","Pcs","Carton")).toBe("");
});
it("keeps batch allocations in stock units but preserves representable carton quantities",()=>{
  const tracked={...cartons,tracking:[{batch_no:"A",qty:12}]};
  expect(receiptQuantities([tracked],{},{row1:["6"]})).toEqual([
    {source_row:"row1",qty:1,uom:"Carton",allocations:[{batch_no:"A",qty:6}]}]);
  expect(receiptQuantities([tracked],{},{row1:["5"]})[0]).toMatchObject({qty:5,uom:"Pcs"});
  expect(()=>receiptQuantities([{...cartons,conversion_factor:0}],{row1:"1"},{})).toThrow();
});
const result={name:"IN-1",docstatus:0,items:[],review:"r2",inspection_messages:["Inspection required"],can_submit:false};
const read=jest.fn(),write=jest.fn();
const view=<TransferScreen profile="Profile" name="OUT-1" scope="site/cashier" close={()=>{}}/>;
beforeEach(()=>{
  jest.resetAllMocks();
  jest.mocked(useSafeAreaInsets).mockReturnValue({top:0,bottom:0,left:0,right:0});
  jest.mocked(useStockAccess).mockReturnValue({cap:{warehouse:"Depot",can_receive:true,can_create_entry:false,can_request:false},isOnline:true,read,write,error:"",retry:jest.fn()});
  read.mockImplementation(async m=>m==="receipt_details"?result:source);
});
const initialDimensions=Dimensions.get("window");
afterEach(async()=>{jest.restoreAllMocks();await act(()=>Dimensions.set({window:initialDimensions,screen:initialDimensions}));});
it("shows the dispatch unit and saves a draft only after local confirmation",async()=>{
  read.mockImplementation(async m=>m==="receipt_details"?result:{...source,items:[cartons]});
  jest.spyOn(Alert,"alert").mockImplementation((_t,_m,buttons)=>buttons?.[1]?.onPress?.());
  write.mockResolvedValue({name:"IN-1"});
  const s=await render(view);
  await s.findByText("12 Pcs");
  await fireEvent.press(s.getByText("Receive stock"));
  await fireEvent.press(s.getByLabelText(/^Cart, /));
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"1");
  await fireEvent.press(s.getByText("Confirm items"));
  expect(write).not.toHaveBeenCalled();
  expect(s.queryByText(/Stock has not been received/)).toBeNull();
  await fireEvent.press(s.getByText("Save"));
  await s.findByText("Inspection required");
  expect(write).toHaveBeenCalledWith("end_transit",expect.objectContaining({save_draft:true,quantities:[{source_row:"row1",qty:1,uom:"Carton"}]}));
});
it("discards unconfirmed edits and restores the confirmed selection when cancelling edits",async()=>{
  const s=await render(view);
  await fireEvent.press(await s.findByText("Receive stock"));
  await fireEvent.press(s.getByLabelText(/^Cart, /));
  expect(s.getByLabelText("Quantity for Milk").props.value).toBe("12");
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"3");
  await fireEvent.press(s.getByText("Confirm items"));
  await fireEvent.press(s.getByText("Edit items"));
  await fireEvent.press(s.getByLabelText(/^Cart, /));
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"2");
  await fireEvent.press(s.getByLabelText("Cancel item selection"));
  expect(s.getByText("3 Pcs")).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
});
it("keeps tracking inputs behind disclosure and prevents over-allocation",async()=>{
  read.mockResolvedValue({...source,items:[{...line,tracking:[{batch_no:"BATCH-A",qty:12}]}]});
  const s=await render(view);
  await fireEvent.press(await s.findByText("Receive stock"));
  await fireEvent.press(s.getByLabelText(/^Cart, /));
  expect(s.queryByLabelText("Accepted quantity from BATCH-A")).toBeNull();
  await fireEvent.press(s.getByLabelText("Expand Milk"));
  await fireEvent.changeText(s.getByLabelText("Accepted quantity from BATCH-A"),"13");
  expect(s.queryByDisplayValue("13")).toBeNull();
  expect(mockToastError).toHaveBeenCalledWith("Only 12 Pcs remain in this transfer.",expect.anything());
  expect(write).not.toHaveBeenCalled();
  await fireEvent.changeText(s.getByLabelText("Accepted quantity from BATCH-A"),"6");
  await fireEvent.changeText(s.getByLabelText("Accepted quantity from BATCH-A"),"13");
  expect(s.getByLabelText("Accepted quantity from BATCH-A").props.value).toBe("6");
  expect(s.queryByText("Check the allocation for MILK.")).toBeNull();
});
it("rejects an excessive carton edit without changing the previous accepted quantity",async()=>{
  read.mockResolvedValue({...source,items:[cartons]});
  const s=await render(view);
  await fireEvent.press(await s.findByText("Receive stock"));
  await fireEvent.press(s.getByLabelText(/^Cart, /));
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"1");
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"3");
  expect(s.getByDisplayValue("1")).toBeTruthy();
  expect(mockToastError).toHaveBeenCalledWith("Only 12 Pcs remain in this transfer.",expect.anything());
  expect(write).not.toHaveBeenCalled();
});
it("bounds individual batches, serials and total quantities without rejecting valid partial edits",()=>{
  const tracked={...line,tracking:[{batch_no:"A",qty:4},{batch_no:"B",qty:8}]};
  expect(receiptEditLimit(tracked,"","Pcs",["5","0"])).toContain("Only 4 Pcs");
  expect(receiptEditLimit({...line,tracking:[{serial_no:"S1",qty:1}]},"","Pcs",["2"])).toContain("serial number");
  expect(receiptEditLimit(cartons,"3","Carton")).toContain("Only 12 Pcs");
  expect(receiptEditLimit(cartons,"0.5","Carton")).toBe("");
  expect(receiptEditLimit(line,"","Pcs")).toBe("");
  expect(receiptEditLimit(tracked,"","Pcs",["4","8"])).toBe("");
});
it("restores a removed transfer row without resetting another line with the same item code",async()=>{
  read.mockResolvedValue({...source,items:[line,{...line,name:"row2",item_name:"Milk second transfer line",remaining_qty:6}]});
  const s=await render(view);
  await fireEvent.press(await s.findByText("Receive stock"));
  await fireEvent.press(s.getByLabelText(/^Cart, /));
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"3");
  await fireEvent.press(s.getByLabelText("Remove Milk second transfer line"));
  await fireEvent.press(s.getByLabelText("Add Milk second transfer line · Line 2"));
  expect(s.getByLabelText("Quantity for Milk").props.value).toBe("3");
  expect(s.getByLabelText("Quantity for Milk second transfer line").props.value).toBe("6");
  await fireEvent.press(s.getByText("Confirm items"));
  expect(s.getByText("Receipt draft")).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
});
it("does not confirm mismatched multi-batch edits, but confirms after allocations match",async()=>{
  read.mockResolvedValue({...source,items:[{...line,tracking:[{batch_no:"A",qty:4},{batch_no:"B",qty:8}]}]});
  const s=await render(view);
  await fireEvent.press(await s.findByText("Receive stock"));
  await fireEvent.press(s.getByLabelText(/^Cart, /));
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"6");
  await fireEvent.press(s.getByText("Confirm items"));
  expect(s.queryByText("Receipt draft")).toBeNull();
  expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining("Select batches or serial numbers totalling 6"));
  await fireEvent.changeText(s.getByLabelText("Accepted quantity from B"),"2");
  await fireEvent.press(s.getByText("Confirm items"));
  expect(s.getByText("6 Pcs")).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
});
it.each([390,820,1280])("keeps the receiving workflow usable at width %s",async width=>{
  await act(()=>Dimensions.set({window:{width,height:1000,scale:1,fontScale:1},screen:{width,height:1000,scale:1,fontScale:1}}));
  const s=await render(view);
  await fireEvent.press(await s.findByText("Receive stock"));
  if(width<1280)await fireEvent.press(s.getByLabelText(/^Cart, /));
  else expect(s.queryByLabelText(/^Cart, /)).toBeNull();
  expect(s.getByLabelText("Quantity for Milk").props.value).toBe("12");
  await fireEvent.press(s.getByText("Confirm items"));
  expect(s.getByText("Save")).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
});
it("replays the exact saved partial receipt after reopening, even when the remaining quantity changes",async()=>{
  let journal:string|null=null;
  jest.mocked(storage.setItemSync).mockImplementation((_k,v)=>{if(typeof v!=="string")throw Error("Expected serialized command");journal=v});
  jest.mocked(storage.getItemSync).mockImplementation(()=>journal);
  jest.mocked(storage.removeItemSync).mockImplementation(()=>{journal=null;return true});
  jest.spyOn(Alert,"alert").mockImplementation((_t,_m,buttons)=>buttons?.[1]?.onPress?.());
  write.mockRejectedValueOnce(Error("no response")).mockResolvedValueOnce({name:"IN-1"});
  const first=await render(view);
  await first.findByText("12 Pcs");
  await fireEvent.press(first.getByText("Receive stock"));
  await fireEvent.press(first.getByLabelText(/^Cart, /));
  await fireEvent.changeText(first.getByLabelText("Quantity for Milk"),"3");
  await fireEvent.press(first.getByText("Confirm items"));
  await fireEvent.press(first.getByText("Save"));
  await first.findByText("Retry same receipt");
  const command=write.mock.calls[0][1];
  expect(command).toEqual({stock_entry:"OUT-1",review:"review-1",request_key:expect.any(String),save_draft:true,quantities:[{source_row:"row1",qty:3,uom:"Pcs"}]});
  expect(command.request_key.length).toBeGreaterThan(0);
  await first.unmount();
  read.mockImplementation(async m=>m==="receipt_details"?result:{...source,fingerprint:"review-2",items:[{...line,remaining_qty:9}]});
  const second=await render(view);
  await fireEvent.press(await second.findByText("Retry same receipt"));
  expect(await second.findByText("Inspection required")).toBeTruthy();
  expect(second.queryByText("Submit receipt")).toBeNull();
  expect(write.mock.calls).toEqual([["end_transit",command],["end_transit",command]]);
  expect(journal).toBeNull();
});
it("preserves a legacy pending receipt command without adding draft-only semantics",async()=>{
  const command={stock_entry:"OUT-1",review:"old-review",request_key:"existing-key",quantities:[{source_row:"row1",qty:3,uom:"Pcs"}]};
  jest.mocked(storage.getItemSync).mockReturnValue(JSON.stringify(command));
  jest.spyOn(Alert,"alert").mockImplementation((_t,_m,buttons)=>buttons?.[1]?.onPress?.());
  write.mockResolvedValue({name:"IN-1"});
  const s=await render(view);
  await fireEvent.press(await s.findByText("Retry same receipt"));
  await s.findByText("Inspection required");
  expect(write).toHaveBeenCalledWith("end_transit",command);
});
it("opens the eligible draft and leaves mixed receipts in Desk",async()=>{
  read.mockImplementation(async m=>m==="receipt_details"?result:{...source,receipts:[
    {name:"IN-MIX",docstatus:0,has_other_warehouses:true},{name:"IN-1",docstatus:0,has_other_warehouses:false}]});
  const s=await render(view);
  await s.findByText("IN-MIX");
  expect(s.queryByText("Review receipt")).toBeNull();
  await fireEvent.press(s.getByText("IN-MIX"));
  expect(read).not.toHaveBeenCalledWith("receipt_details",expect.anything(),expect.anything());
  await fireEvent.press(s.getByText("IN-1"));
  expect(await s.findByText("Inspection required")).toBeTruthy();
});
it("bounds quantities and takes only the selected tracking identities",()=>{
  expect(()=>receiptQuantities([line],{row1:"13"},{})).toThrow();
  expect(()=>receiptQuantities([line],{row1:"0.5"},{})).toThrow();
  const tracked={...line,tracking:[{batch_no:"A",qty:4},{batch_no:"B",qty:8}]};
  expect(receiptQuantities([tracked],{},{row1:["0","2"]})).toEqual([
    {source_row:"row1",uom:"Pcs",qty:2,allocations:[{batch_no:"B",qty:2}]}]);
  expect(()=>receiptQuantities([tracked],{},{row1:["5"]})).toThrow();
});
it("requires an explicit choice between draft receipts without submitting or deleting either",async()=>{
  read.mockImplementation(async method=>method==="receipt_details"?result:{...source,receipts:[
    {name:"IN-1",docstatus:0,has_other_warehouses:false},{name:"IN-2",docstatus:0,has_other_warehouses:false}]});
  const screen=await render(view);
  await screen.findByText(/Multiple draft receipts exist/);
  expect(read).not.toHaveBeenCalledWith("receipt_details",expect.anything(),expect.anything());
  expect(screen.queryByText("Receive stock")).toBeNull();
  await fireEvent.press(screen.getByText("IN-2"));
  await screen.findByText("Inspection required");
  expect(read).toHaveBeenCalledWith("receipt_details",{stock_entry:"OUT-1",receipt:"IN-2"},expect.anything());
  expect(write).not.toHaveBeenCalled();
});

const inspection={name:null,modified:null,docstatus:0,item_name:"Milk",template:null,can_write:true,can_submit:true,
  readings:[],sample_size:1,manual_inspection:false,status:"Rejected",remarks:""};
async function inspectionView(state:object=inspection){
  read.mockImplementation(async method=>{
    if(method==="inspection_details")return state;
    if(method==="inspection_templates")return [{name:"Cold chain"}];
    if(method==="inspection_parameters")return [{name:"Seal integrity"}];
    if(method==="inspection_template_details")return {...inspection,template:"Cold chain",readings:[{
      specification:"Temperature",numeric:1,min_value:1,max_value:5,manual_inspection:0,status:"Rejected",values:Array(10).fill("")}]};
    if(method==="receipt_details")return {...result,items:[{...line,qty:1,uom:"Pcs",inspection:{required:true,blocked:true,status:"Pending",create_url:"allowed"}},
      {...line,name:"row2",item_name:"Cream",qty:2,uom:"Pcs",inspection:{required:true,blocked:true,status:"Pending"}}]};
    return {...source,receipts:[{name:"IN-1",docstatus:0,has_other_warehouses:false}]};
  });
  const s=await render(view);
  await fireEvent.press(await s.findByText("IN-1"));
  await fireEvent.press(await s.findByText("Inspect item"));
  await s.findByText("Quality inspection");
  return s;
}
it("saves the selected template and readings, reviews the saved result, then submits the same revision",async()=>{
  const s=await inspectionView();
  await fireEvent.press(await s.findByText("Choose template"));
  await fireEvent.press(await s.findByText("Cold chain"));
  await s.findByText("Temperature");
  await fireEvent.changeText(s.getByLabelText("Temperature reading 1"),"4");
  expect(s.queryByText("Submit inspection")).toBeNull();
  write.mockRejectedValueOnce(Error("Connection interrupted"));
  await fireEvent.press(s.getByText("Save"));
  await s.findByText("Connection interrupted");
  expect(s.getByDisplayValue("4")).toBeTruthy();
  write.mockImplementationOnce(async(_method,args)=>({...args.payload,name:"QI-1",modified:"version2",status:"Accepted"}));
  await fireEvent.press(s.getByText("Save"));
  expect(write).toHaveBeenCalledWith("save_inspection",expect.objectContaining({row_name:"row1",receipt:"IN-1",stock_entry:"OUT-1",payload:expect.objectContaining({
    template:"Cold chain",submit:false,readings:[expect.objectContaining({values:["4",...Array(9).fill("")]})]})}));
  jest.spyOn(Alert,"alert").mockImplementation((_t,_m,buttons)=>buttons?.[1]?.onPress?.());
  write.mockResolvedValueOnce({...inspection,name:"QI-1",docstatus:1,can_write:false,status:"Accepted"});
  await fireEvent.press(await s.findByText("Submit inspection"));
  await s.findByText("QI-1 · Submitted · Accepted");
  expect(write.mock.calls.at(-1)?.[1].payload).toMatchObject({name:"QI-1",modified:"version2",submit:true});
  await fireEvent.press(s.getByLabelText("Back to receipt"));
  await s.findByText("Inspect item");
  expect(read.mock.calls.filter(([m])=>m==="receipt_details")).toHaveLength(2);
});
it("offers only the authorized transition to a workflow reviewer without edit access",async()=>{
  const s=await inspectionView({...inspection,name:"QI-2",modified:"revision",can_write:false,workflow:{state:"Review",actions:[{action:"Approve",next_state:"Approved"}]}});
  await s.findByText("Approve");
  expect(s.queryByText("Save")).toBeNull();
  expect(s.queryByText("Submit inspection")).toBeNull();
  expect(s.queryByText("Choose template")).toBeNull();
  jest.spyOn(Alert,"alert").mockImplementation((_t,_m,buttons)=>buttons?.[1]?.onPress?.());
  write.mockRejectedValueOnce(Error("This inspection changed. Reopen it."));
  await fireEvent.press(s.getByText("Approve"));
  await s.findByText("This inspection changed. Reopen it.");
  expect(write.mock.calls[0][1].payload).toMatchObject({action:"Approve",submit:false,modified:"revision"});
});
it("adds a manual check to a receipt item without creating a parameter master",async()=>{
  const s=await inspectionView();
  await fireEvent.press(await s.findByText("Add manual check"));
  await fireEvent.press(await s.findByText("Seal integrity"));
  await fireEvent.press(s.getByText("Accepted"));
  write.mockImplementationOnce(async (_method,args)=>({...args.payload,name:"QI-3",modified:"v1"}));
  await fireEvent.press(s.getByText("Save"));
  expect(write).toHaveBeenCalledWith("save_inspection",expect.objectContaining({payload:expect.objectContaining({
    readings:[expect.objectContaining({specification:"Seal integrity",status:"Accepted",manual_inspection:1})],submit:false})}));
});
