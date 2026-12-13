import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { StockWorkspace } from "@/features/stock/StockLauncher";
import { router } from "expo-router";
import { StockMoreSheet } from "@/features/stock/StockMoreSheet";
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
	getVunaMethod: jest.fn(),
	postVunaJsonMethod: jest.fn(),
	postFrappeJsonMethod: jest.fn(),
}));
jest.mock("@/features/restaurant/components/Sheet", () => ({
	Sheet: ({ children }: { children: React.ReactNode }) => children,
}));
const mockRead = jest.mocked(getVunaMethod);
const mockWrite = jest.mocked(postVunaJsonMethod);
beforeEach(() => jest.resetAllMocks());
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
it("closes More and navigates to the dedicated Stock page", async () => {
	mockRead.mockResolvedValue({warehouse:"Depot",can_request:true,can_create_entry:false});
	function Harness() {
		const [open, show] = useState(true);
		return <StockMoreSheet profile="Ruiru Depot" visible={open} onClose={()=>show(false)} />;
	}
	const s = await render(<Harness />);
	await fireEvent.press(await s.findByText("Stock"));
	expect(router.push).toHaveBeenCalledWith("/stock");
	expect(s.queryByText("Stock")).toBeNull();
});
it("opens on history and offers permitted document types only after New", async () => {
	mockRead.mockImplementation(async (_site,_sid,method) => method.endsWith("capabilities")
		? {warehouse:"Depot",can_create_entry:true,can_view_entries:true}
		: [{name:"STE-2",stock_entry_type:"Material Issue"}]);
	const open = jest.fn();
	const s = await render(<StockWorkspace profile="Depot" close={jest.fn()} onNew={open}/>);
	expect(await s.findByText("STE-2")).toBeTruthy();
	expect(s.queryByText("Stock entry")).toBeNull();
	await fireEvent.press(s.getByText("New"));
	expect(s.queryByText("Material request")).toBeNull();
	await fireEvent.press(await s.findByText("Stock entry"));
	expect(open).toHaveBeenCalledWith("entry");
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
	await fireEvent(s.getByDisplayValue(""), "focus");
	expect(await s.findByLabelText("Fresh Milk · MILK")).toBeTruthy();
	expect(mockRead).toHaveBeenCalledWith("site","sid","vunapos.api.stock.stock_entry_items",{pos_profile:"Ruiru Depot",warehouse:"Depot",query:""},expect.anything());
	await fireEvent.changeText(s.getByDisplayValue(""), "MILK");
	await fireEvent.press(await s.findByLabelText("Fresh Milk · MILK"));
	expect(s.queryByLabelText("Change unit: Nos")).toBeNull();
	await fireEvent.changeText(s.getByLabelText("Quantity (Nos)"), "3");
	expect(s.getByText(/KES\s*13\.45 \/ Nos/)).toBeTruthy();
	expect(s.getByText(/KES\s*40\.34$/)).toBeTruthy();
	const lookup = s.getAllByDisplayValue("").at(-1)!;
	await fireEvent(lookup,"focus");
	await fireEvent.press(await s.findByLabelText("Tea · TEA"));
	expect(s.getByLabelText("Collapse TEA")).toBeTruthy();
	expect(s.queryByLabelText("Quantity (Nos)")).toBeNull();
	await fireEvent.press(s.getByLabelText("Expand MILK"));
	expect(s.getByDisplayValue("3")).toBeTruthy();
	expect(s.queryByLabelText("Quantity (Box)")).toBeNull();
	await fireEvent.press(s.getByLabelText("Expand TEA"));
	await fireEvent.press(s.getByLabelText("Remove TEA"));
	await fireEvent.press(s.getByText("Save draft"));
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
	await fireEvent.changeText(s.getByDisplayValue(""), "Toner");
	await fireEvent.press(await s.findByLabelText("Colored Toner · 001"));
	await fireEvent.press(s.getByText("Send transfer request"));
	await waitFor(() =>
		expect(mockWrite).toHaveBeenCalledWith(
			"site",
			"sid",
			"vunapos.api.stock.create_request",
			expect.objectContaining({
				items: [{ item_code: "001", qty: 1, uom: "Box" }],
				pos_profile: "Ruiru Depot",
				request_key: expect.any(String),
			}),
		),
	);
	expect(await s.findByText("Saved as draft")).toBeTruthy();
	expect(s.queryByText("Submit stock entry")).toBeNull();
});
