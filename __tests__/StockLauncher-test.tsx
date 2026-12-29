import { PaperProvider } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { Editor, StockWorkspace } from "@/features/stock/StockLauncher";
import { StockDocumentScreen } from "@/features/stock/StockDocumentScreen";
import { Alert } from "react-native";

import { PosBottomNavigation } from "@/features/pos/components/PosBottomNavigation";
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
import { useState } from "react";
import { getVunaMethod, postFrappeJsonMethod, postVunaJsonMethod } from "@/services/frappeClient";
import { StockTracking } from "@/features/stock/StockTracking";
import type { Allocation } from "@/features/stock/model";
jest.mock("expo-router",()=>({router:{push:jest.fn()}}));
jest.mock("expo-font", () => ({
	...jest.requireActual("expo-font"),
	isLoaded: () => true,
}));

jest.mock("@/features/auth/AppSessionProvider", () => ({
	useAppSession: () => ({ companyUrl: "site", sessionId: "sid" }),
}));
jest.mock("@/services/NetworkStatusProvider", () => ({
	useNetworkStatus: () => ({ isOnline: true }),
}));
jest.mock("@/services/frappeClient", () => ({
	isFrappeConnectionError: jest.requireActual("@/services/frappeClient").isFrappeConnectionError,
	getVunaMethod: jest.fn(),
	postVunaJsonMethod: jest.fn(),
	postFrappeJsonMethod: jest.fn(),
}));
jest.mock("@/features/restaurant/components/Sheet", () => ({
	Sheet: ({ children }: { children: React.ReactNode }) => children,
}));
const mockRead = jest.mocked(getVunaMethod);
const mockWrite = jest.mocked(postVunaJsonMethod);
beforeEach(() => { jest.resetAllMocks(); jest.mocked(useSafeAreaInsets).mockReturnValue({ top: 0, bottom: 0, left: 0, right: 0 }); });
it("suggests available outgoing batches in stock UOM and does not allocate inward rows from existing stock", async () => {
	const suggest = jest.mocked(postFrappeJsonMethod);
	suggest.mockResolvedValue([{batch_no:"A",qty:8},{batch_no:"B",qty:10}]);
	function Harness({inward}:{inward:boolean}) {
		const [tracking,setTracking] = useState<Allocation[]>();
		return <StockTracking row={{item:{name:"Milk",item_name:"Milk", stock_uom:"Pc",has_batch_no:1,
			uoms:[{uom:"Case",conversion_factor:6}]},qty:"2",uom:"Case",rate:"",tracking}}
			inward={inward} warehouse="Depot" change={setTracking}/>;
	}
	const screen = await render(<Harness inward={false}/>);
	await fireEvent.press(await screen.findByText("Batches · 12 / 12 Pc"));
	expect(screen.getByDisplayValue("8")).toBeTruthy();
	expect(screen.getByDisplayValue("4")).toBeTruthy();
	expect(suggest).toHaveBeenCalledWith("site","sid",expect.stringContaining("get_auto_data"),
		expect.objectContaining({item_code:"Milk",warehouse:"Depot",qty:12}),expect.anything());
	await screen.rerender(<Harness key="output" inward/>);
	await fireEvent.press(screen.getByText("Batches · 0 / 12 Pc"));
	await fireEvent.press(screen.getByText("Add batch"));
	expect(screen.getByDisplayValue("12")).toBeTruthy();
	expect(suggest).toHaveBeenCalledTimes(1);
});
it("opens authorized stock history from the primary retail tab", async () => {
  mockRead.mockResolvedValue({warehouse:"Depot",can_request:true,can_create_entry:false});
  const navigate=jest.fn();
  const screen=await render(<PosBottomNavigation activeTab="Home" stockProfile="Ruiru Depot" onTabChange={navigate}/>);
  await fireEvent.press(await screen.findByRole("tab",{name:"Stock"}));
  expect(navigate).toHaveBeenCalledWith("Stock");
});
it("opens on history and offers permitted document types only after New", async () => {
	mockRead.mockImplementation(async (_site,_sid,method) => method.endsWith("capabilities")
		? {warehouse:"Depot",can_create_entry:true,can_view_entries:true}
		: [{name:"STE-2",stock_entry_type:"Material Issue"}]);
	const open = jest.fn();
	const s = await render(<PaperProvider><StockWorkspace profile="Depot" close={jest.fn()} onNew={open}/></PaperProvider>);
	expect(await s.findByText("STE-2")).toBeTruthy();
	expect(s.queryByText("Stock entry")).toBeNull();
	await fireEvent.press(s.getByText("New"));
	expect(s.queryByText("Material request")).toBeNull();
	await fireEvent.press(await s.findByText("Stock entry"));
	expect(open).toHaveBeenCalledWith("entry");
});
it("falls back from a forbidden remembered tab and opens the permitted history row",async()=>{
	mockRead.mockImplementation(async (_site,_sid,method)=>method.endsWith("capabilities")
		? {warehouse:"Depot",can_view_requests:true} : [{name:"MR-8"}]);
	const history={restore:()=>"entries:submitted",remember:jest.fn(),open:jest.fn()};
	const s=await render(<StockWorkspace profile="Depot" close={jest.fn()} history={history}/>);
	await fireEvent.press(await s.findByText("MR-8"));
	expect(history.open).toHaveBeenCalledWith("request","MR-8");
	expect(mockRead).toHaveBeenCalledWith("site","sid","vunapos.api.stock.list_requests",{pos_profile:"Depot",docstatus:"0",start:"0"},expect.anything());
	await fireEvent.press(s.getByText("Submitted Requests"));
	expect(history.remember).toHaveBeenCalledWith("requests:submitted");
	expect(s.queryByText("New")).toBeNull();
});
it("shows incoming transfers even when receiving is the cashier's only stock permission",async()=>{
	mockRead.mockImplementation(async (_site,_sid,method)=>method.endsWith("capabilities")?
		{warehouse:"Depot",can_receive:true}:[{name:"OUT-5",receipt_status:"Awaiting receipt"}]);
	const history={restore:()=>"entries:submitted",remember:jest.fn(),open:jest.fn()};
	const s=await render(<StockWorkspace profile="Depot" close={jest.fn()} history={history}/>);
	await fireEvent.press(await s.findByText("OUT-5"));
	expect(history.open).toHaveBeenCalledWith("transit","OUT-5");
	expect(mockRead).toHaveBeenCalledWith("site","sid","vunapos.api.stock.list_transit",{pos_profile:"Depot",start:"0"},expect.anything());
	expect(s.queryByText("Drafts")).toBeNull();
	expect(s.queryByText("New")).toBeNull();
});
it("uses the workflow action and modified timestamp rather than direct submission",async()=>{
	mockRead.mockImplementation(async (_site,_sid,method)=>method.endsWith("capabilities")
		? {warehouse:"Depot",can_view_entries:true} : {items:[],docstatus:0,modified:"v1",can_submit:true,workflow:{state:"Draft",actions:[{action:"Send for approval",next_state:"Pending"}]}});
	const alert=jest.spyOn(Alert,"alert").mockImplementation((_title,_message,buttons)=>buttons?.[1]?.onPress?.());
	try {
		const s=await render(<PaperProvider><StockDocumentScreen profile="Depot" kind="entry" name="STE-2" close={jest.fn()}/></PaperProvider>);
		await fireEvent.press(await s.findByText("Actions"));
		await fireEvent.press(await s.findByText("Send for approval"));
		expect(s.queryByText("Submit")).toBeNull();
		expect(alert).not.toHaveBeenCalled();
		expect(mockWrite).toHaveBeenCalledWith("site","sid","vunapos.api.stock.stock_entry_workflow_action",{pos_profile:"Depot",name:"STE-2",action:"Send for approval",modified:"v1"});
	}finally{alert.mockRestore()}
});
it("keeps confirmation for a custom-named cancelling transition",async()=>{
  mockRead.mockImplementation(async (_site,_sid,method)=>method.endsWith("capabilities")
    ? {warehouse:"Depot",can_view_entries:true} : {items:[],docstatus:0,modified:"v1",workflow:{state:"Draft",actions:[{action:"Retire document",next_state:"Retired",next_docstatus:2}]}});
  const alert=jest.spyOn(Alert,"alert").mockImplementation(()=>{});
  try {
    const screen=await render(<PaperProvider><StockDocumentScreen profile="Depot" kind="entry" name="STE-2" close={jest.fn()}/></PaperProvider>);
    await fireEvent.press(await screen.findByText("Actions"));
    await fireEvent.press(screen.getByText("Retire document"));
    expect(alert).toHaveBeenCalled();
    expect(mockWrite).not.toHaveBeenCalled();
  } finally {alert.mockRestore()}
});
it("dismisses the footer workflow menu on Android Back without leaving or applying a transition",async()=>{
  mockRead.mockImplementation(async (_site,_sid,method)=>method.endsWith("capabilities")
    ? {warehouse:"Depot",can_view_entries:true} : {items:[],docstatus:0,modified:"v1",workflow:{state:"Draft",actions:[{action:"Approve",next_state:"Approved"}]}});
  const close=jest.fn();
  const screen=await render(<PaperProvider><StockDocumentScreen profile="Depot" kind="entry" name="STE-2" close={close}/></PaperProvider>);
  await fireEvent.press(await screen.findByText("Actions"));
  expect(screen.getByText("Approve")).toBeTruthy();
  await fireEvent(screen.getByText("Approve"),"requestClose");
  expect(screen.queryByText("Approve")).toBeNull();
  expect(close).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
});
it("opens a submitted material request for read-only access without actions",async()=>{
	mockRead.mockImplementation(async (_site,_sid,method)=>method.endsWith("capabilities")?
		{warehouse:"Depot",can_view_requests:true}: {result:{docstatus:1,status:"Approved",modified:"v2"},items:[{item_code:"MILK",qty:2,uom:"Box"}]});
	const s=await render(<StockDocumentScreen profile="Depot" kind="request" name="MR-8" close={jest.fn()}/>);
	expect(await s.findByText("Approved")).toBeTruthy();
	expect(s.getByText("2 Box")).toBeTruthy();
	expect(s.queryByText("Submit")).toBeNull();
	expect(s.queryByText("Edit")).toBeNull();
});
it("updates an editable entry without create permission, preserving row metadata and its revision",async()=>{
	const line={name:"MILK",item_name:"Milk",qty:"2",stock_uom:"Nos",uom:"Box",uoms:[{uom:"Box",conversion_factor:6}],has_batch_no:1,tracking:[{batch_no:"B1",qty:12}],extra:{custom_shelf:"A"}};
	const editor={name:"STE-8",modified:"rev1",type:"Issue",source:"Depot",target:"",inputs:[line],outputs:[],values:{remarks:"Keep this"}};
	mockRead.mockImplementation(async (_site,_sid,method)=>{
		if(method.endsWith("capabilities"))return {warehouse:"Depot",can_view_entries:true,can_create_entry:false};
		if(method.endsWith("stock_entry_form"))return {choices:[{name:"Issue",purpose:"Material Issue",layout:"issue"}],warehouses:["Depot"],currency:"KES"};
		return {items:[],docstatus:0,modified:"rev1",editor};
	});
	mockWrite.mockRejectedValueOnce(Error("The draft changed. Reopen it before saving edits."));
	const s=await render(<StockDocumentScreen profile="Depot" kind="entry" name="STE-8" close={jest.fn()}/>);
	await fireEvent.press(await s.findByText("Edit"));
	await s.findByDisplayValue("Keep this");
	await fireEvent.press(s.getByText("Save"));
	expect(await s.findByText(/The draft changed/)).toBeTruthy();
	expect(mockWrite).toHaveBeenCalledWith("site","sid","vunapos.api.stock.update_stock_entry",{
		pos_profile:"Depot",name:"STE-8",modified:"rev1",stock_entry_type:"Issue",source:"Depot",target:"",
		values:{remarks:"Keep this"},inputs:[{item_code:"MILK",qty:2,uom:"Box",tracking:[{batch_no:"B1",qty:12}],custom_shelf:"A"}],outputs:[]});
	expect(mockWrite).toHaveBeenCalledTimes(1);
});
it("saves an existing request without holding, submitting or creating a second request",async()=>{
	mockRead.mockImplementation(async (_site,_sid,method)=>{
		if(method.endsWith("capabilities"))return {warehouse:"Depot",can_view_requests:true};
		if(method.endsWith("request_draft"))return {name:"MR-8",modified:"v2",requiredBy:"2027-01-01",notes:"Keep cold",submitAllowed:true,lines:[{item:{item_code:"MILK",stock_uom:"L",item_name:"Milk"},qty:4,uom:"L"}]};
		return {result:{docstatus:0,modified:"v2"},items:[],can_edit:true};
	});
	mockWrite.mockResolvedValue({docstatus:0,name:"MR-8",modified:"v3"});
	const s=await render(<StockDocumentScreen profile="Depot" kind="request" name="MR-8" close={jest.fn()}/>);
	await fireEvent.press(await s.findByText("Edit"));
	await fireEvent.changeText(await s.findByDisplayValue("Keep cold"),"Deliver cold");
	expect(s.queryByText("Save and hold")).toBeNull();
	expect(s.queryByText("Save and submit")).toBeNull();
	await fireEvent.press(s.getByText("Save"));
	await s.findByText("Edit");
	expect(mockWrite).toHaveBeenCalledWith("site","sid","vunapos.api.stock.create_request",expect.objectContaining({
		draft_name:"MR-8",draft_modified:"v2",save_only:true,notes:"Deliver cold",items:[{item_code:"MILK",qty:4,uom:"L"}]}));
});
it("saves a receipt without posting when a workflow controls submission", async () => {
	mockRead.mockImplementation(async (_site, _sid, method) => {
		if (method.endsWith("capabilities"))
			return { warehouse: "Depot", can_create_entry: true, can_request: false };
		if (method.endsWith("stock_entry_form"))
			return {
				choices: [
					{
						name: "Depot Receipt",
						purpose: "Material Receipt",
						layout: "receipt",
					},
				],
				warehouses: ["Depot"],
				currency: "KES",
			};
		if (method.endsWith("stock_entry_items"))
			return [
				{ name: "MILK", item_name: "Fresh Milk", stock_uom: "Nos", rate: 13.445590413 },
				{ name: "TEA", item_name: "Tea", stock_uom: "Box" },
			];
		throw Error(method);
	});
	mockWrite.mockResolvedValue({
		name: "STE-1",
		modified: "v1",
		docstatus: 0,
		can_submit: false,
	});
	const s = await render(<StockWorkspace mode="entry" profile="Ruiru Depot" close={jest.fn()} />);
	await fireEvent.press(await s.findByText("Stock entry type: Select"));
	await fireEvent.press(s.getByText("Depot Receipt"));
  await fireEvent.press(s.getByText("Add items"));
  await fireEvent.press(await s.findByLabelText("Add Fresh Milk"));
  expect(mockRead).toHaveBeenCalledWith("site","sid","vunapos.api.stock.stock_entry_items",{pos_profile:"Ruiru Depot",warehouse:"Depot",query:"",start:"0",page_length:"60"},expect.anything());
  await fireEvent.press(s.getByLabelText("Cart, 1 items"));
  await fireEvent.changeText(s.getByLabelText("Quantity for Fresh Milk"),"3");
  await fireEvent.press(s.getByLabelText("Expand MILK"));
  expect(s.getByText(/KES\s*13\.45 \/ Nos/)).toBeTruthy();
  await fireEvent.press(s.getByText("Confirm items"));
  expect(mockWrite).not.toHaveBeenCalled();
	await fireEvent.press(s.getByText("Save"));
	expect(await s.findByText("STE-1")).toBeTruthy();
	expect(mockWrite).toHaveBeenCalledWith(
		"site",
		"sid",
		"vunapos.api.stock.create_stock_entry",
		{
			pos_profile: "Ruiru Depot",
			stock_entry_type: "Depot Receipt",
			source: "",
			target: "Depot",
			inputs: [{ item_code: "MILK", qty: 3 }],
			outputs: [],
			values: {},
		},
	);
	expect(s.queryByText("Submit stock entry")).toBeNull();
});
it("creates a transfer request from the stock catalogue rather than the selling catalogue", async () => {
	mockRead.mockImplementation(async (_url, _sid, method) => {
		if (method.endsWith("capabilities"))
			return { warehouse: "Depot", can_request: true, can_create_entry: false };
		if (method.endsWith(".catalogue"))
			return [
				{
					name: "001",
					item_code: "001",
					item_name: "Colored Toner",
					stock_uom: "Box",
				},
			];
		throw Error(method);
	});
	mockWrite.mockResolvedValue({ name: "MR-1", docstatus: 0 });
	const s = await render(<StockWorkspace mode="request" profile="Ruiru Depot" close={jest.fn()} />);
	await s.findByText("Material request");
	await fireEvent.press(s.getByText("Add items"));
	await fireEvent.changeText(s.getByLabelText("Search items"), "Toner");
	await fireEvent.press(await s.findByLabelText("Add Colored Toner"));
	await fireEvent.press(s.getByLabelText("Cart, 1 items"));
	await fireEvent.press(s.getByText("Confirm items"));
	expect(mockWrite).not.toHaveBeenCalled();
	await fireEvent.changeText(s.getByLabelText("Required by"), "");
	await fireEvent.press(s.getByText("Save"));
	expect(s.getByText("Enter the required date as YYYY-MM-DD.")).toBeTruthy();
	expect(mockWrite).not.toHaveBeenCalled();
	await fireEvent.changeText(s.getByLabelText("Required by"), "2027-01-01");
	expect(s.queryByText("Enter the required date as YYYY-MM-DD.")).toBeNull();
	await fireEvent.press(s.getByText("Save"));
	await waitFor(() =>
		expect(mockWrite).toHaveBeenCalledWith(
			"site",
			"sid",
			"vunapos.api.stock.create_request",
			expect.objectContaining({
				items: [{ item_code: "001", qty: 1, uom: "Box" }],
				pos_profile: "Ruiru Depot",
				request_key: expect.any(String),
				save_only: true,
			}),
		),
	);
	expect(await s.findByText("MR-1")).toBeTruthy();
	expect(s.queryByText("Submit stock entry")).toBeNull();
});

it("appends stock pages on scroll without losing earlier rows or repeating the lookahead record", async () => {
  mockRead.mockImplementation(async (_site, _sid, method, args) => method.endsWith("capabilities")
    ? { warehouse:"Depot",can_view_requests:true }
    : Number(args?.start) === 0 ? Array.from({length:21},(_,i)=>({name:"MR-"+i,display_status:"Draft"})) : [{name:"MR-20",display_status:"Draft"}]);
  const screen = await render(<StockWorkspace profile="Depot" close={jest.fn()}/>);
  await screen.findByText("MR-0");
  expect(screen.getByText("20 transactions loaded")).toBeTruthy();
  await fireEvent(screen.getByTestId("stock-transactions-list"), "endReached");
  await screen.findByText("21 transactions");
  expect(screen.getByText("MR-0")).toBeTruthy();
  expect(mockRead).toHaveBeenCalledWith("site", "sid", "vunapos.api.stock.list_requests", { pos_profile:"Depot", start:"20", docstatus:"0" }, expect.anything());
  expect(screen.queryByText("Next")).toBeNull();
});

it("keeps section edits temporary and preserves parent draft fields and the other section",async()=>{
  const item={name:"MILK",item_name:"Milk",stock_uom:"Nos"};
  const input={item,qty:"2",uom:"Nos",rate:"",extra:{custom_shelf:"A"}};
  const output={...input,item:{...item,name:"PACK",item_name:"Pack"},qty:"1"};
  const read=jest.fn().mockResolvedValue([item,output.item]);
  const write=jest.fn().mockRejectedValue(Error("Stop after payload inspection"));
  const draft={name:"STE-9",modified:"v4",source:"Store",target:"Depot",notes:"Preserve me",
    inputs:[input],outputs:[output],choice:{name:"Repack",purpose:"Repack",layout:"conversion" as const},
    form:{choices:[{name:"Repack",purpose:"Repack",layout:"conversion" as const}],warehouses:["Store","Depot"],currency:"KES"}};
  const s=await render(<Editor profile="Depot" mode="entry" draft={draft} cap={{warehouse:"Depot",can_request:true,can_create_entry:true}} read={read} write={write} close={jest.fn()}/>);
  await fireEvent.press(s.getAllByText("Add items")[0]);
  await fireEvent.press(s.getByLabelText("Cart, 1 items"));
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"5");
  expect(s.queryByText("Cancel")).toBeNull();
  await fireEvent.press(s.getByLabelText("Close cart"));
  await fireEvent.press(s.getByLabelText("Cancel item selection"));
  expect(s.getByDisplayValue("Preserve me")).toBeTruthy();
  await fireEvent.press(s.getAllByText("Add items")[0]);
  await fireEvent.press(s.getByLabelText("Cart, 1 items"));
  expect(s.getByDisplayValue("2")).toBeTruthy();
  await fireEvent.changeText(s.getByLabelText("Quantity for Milk"),"3");
  await fireEvent.press(s.getByText("Confirm items"));
  expect(write).not.toHaveBeenCalled();
  await fireEvent.press(s.getAllByText("Add items")[1]);
  await fireEvent.press(s.getByLabelText("Cart, 1 items"));
  expect(s.getByDisplayValue("1")).toBeTruthy();
  await fireEvent.press(s.getByText("Confirm items"));
  await fireEvent.press(s.getByText("Save"));
  expect(write).toHaveBeenCalledWith("update_stock_entry",expect.objectContaining({name:"STE-9",modified:"v4",source:"Store",target:"Depot",values:{remarks:"Preserve me"},
    inputs:[{item_code:"MILK",qty:3,custom_shelf:"A"}],outputs:[{item_code:"PACK",qty:1,custom_shelf:"A"}]}));
  expect(input.qty).toBe("2");
});

it("reuses the stock editor for mapped returns without replacing source rows",async()=>{
  const choice={name:"Material Transfer",purpose:"Material Transfer",layout:"transfer" as const};
  const write=jest.fn().mockResolvedValue({name:"STE",docstatus:0});
  const screen=await render(<Editor profile="Depot" mode="entry" draft={{
    mapped_return:true,name:"STE",modified:"v1",source:"Depot",target:"Other",notes:"Return",
    inputs:[{item:{name:"MILK",item_name:"Milk",stock_uom:"Nos",row_id:"ROW"},qty:"5",uom:"Nos",rate:""}],
    outputs:[],choice,form:{choices:[choice],warehouses:["Depot","Other"],currency:"KES"}}}
    cap={{warehouse:"Depot",can_request:false,can_create_entry:true}} read={jest.fn()} write={write} close={jest.fn()}/>);
  expect(screen.queryByText("Add items")).toBeNull();
  await fireEvent.changeText(screen.getByLabelText("Quantity for Milk"),"3");
  await fireEvent.press(screen.getByText("Save"));
  await waitFor(()=>expect(write).toHaveBeenCalledWith("update_stock_entry",expect.objectContaining({
    name:"STE",modified:"v1",inputs:[{row_id:"ROW",item_code:"MILK",qty:3,uom:"Nos"}],values:{remarks:"Return"}
  })));
});

it.each([
  ["Material Issue","issue","Outgoing items"],
  ["Material Receipt","receipt","Incoming items"],
  ["Material Transfer","transfer","Items to transfer"],
  ["Material Transfer for Manufacture","transfer","Materials to transfer"],
  ["Manufacture","conversion","Consumed materials"],
  ["Repack","conversion","Consumed items"],
] as const)("uses purpose-specific sections for %s without changing the custom type",async(purpose,layout,label)=>{
  const choice={name:"Custom "+purpose,purpose,layout};
  const s=await render(<Editor profile="Depot" mode="entry" draft={{name:"STE",modified:"v1",source:"Depot",target:"Other",notes:"",inputs:[],outputs:[],choice,
    form:{choices:[choice],warehouses:["Depot","Other"],currency:"KES"}}}
    cap={{warehouse:"Depot",can_request:true,can_create_entry:true}} read={jest.fn().mockResolvedValue([])} write={jest.fn()} close={jest.fn()}/>);
  expect(s.getByText(label)).toBeTruthy();
  if(purpose==="Manufacture")expect(s.getByText("Finished goods")).toBeTruthy();
  if(purpose==="Repack")expect(s.getByText("Produced items")).toBeTruthy();
});
