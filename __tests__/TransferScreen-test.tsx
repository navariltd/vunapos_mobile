import {Alert} from "react-native";
import {fireEvent,render} from "@testing-library/react-native";
import {TransferScreen} from "@/features/stock/TransferScreen";
import {receiptQuantities,type TransitItem} from "@/features/stock/receiveTransfer";
import {useStockAccess} from "@/features/stock/StockLauncher";
import storage from "expo-sqlite/kv-store";

jest.mock("@/features/stock/StockLauncher",()=>({useStockAccess:jest.fn()}));
jest.mock("expo-sqlite/kv-store",()=>({getItemSync:jest.fn(),setItemSync:jest.fn(),removeItemSync:jest.fn()}));
jest.mock("expo-font",()=>({...jest.requireActual("expo-font"),isLoaded:()=>true}));
const line:TransitItem={name:"row1",item_name:"Milk",item_code:"MILK",remaining_qty:12,stock_uom:"Pcs",whole_stock_uom:true};
const source={name:"OUT-1",warehouse:"Depot",status:"Awaiting receipt",fingerprint:"review-1",items:[line],receipts:[]};
const result={name:"IN-1",docstatus:0,items:[],review:"r2",inspection_messages:["Inspection required"],can_submit:false};
const read=jest.fn(),write=jest.fn();
const view=<TransferScreen profile="Profile" name="OUT-1" scope="site/cashier" close={()=>{}}/>;
beforeEach(()=>{
  jest.resetAllMocks();
  jest.mocked(useStockAccess).mockReturnValue({cap:{warehouse:"Depot",can_receive:true,can_create_entry:false,can_request:false},isOnline:true,read,write,error:"",retry:jest.fn()});
  read.mockImplementation(async m=>m==="receipt_details"?result:source);
});
afterEach(()=>jest.restoreAllMocks());
it("replays the exact saved partial receipt after reopening, even when the remaining quantity changes",async()=>{
  let journal:string|null=null;
  jest.mocked(storage.setItemSync).mockImplementation((_k,v)=>{if(typeof v!=="string")throw Error("Expected serialized command");journal=v});
  jest.mocked(storage.getItemSync).mockImplementation(()=>journal);
  jest.mocked(storage.removeItemSync).mockImplementation(()=>{journal=null;return true});
  jest.spyOn(Alert,"alert").mockImplementation((_t,_m,buttons)=>buttons?.[1]?.onPress?.());
  write.mockRejectedValueOnce(Error("no response")).mockResolvedValueOnce({name:"IN-1"});
  const first=await render(view);
  await first.findByText("12 Pcs remaining");
  await fireEvent.changeText(first.getByDisplayValue(""),"3");
  await fireEvent.press(first.getByText("Review receipt"));
  await first.findByText("Retry same receipt");
  const command=write.mock.calls[0][1];
  expect(command).toEqual({stock_entry:"OUT-1",review:"review-1",request_key:expect.any(String),quantities:[{source_row:"row1",qty:3,uom:"Pcs"}]});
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
