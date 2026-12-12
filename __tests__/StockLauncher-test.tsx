import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { StockLauncher } from "@/features/stock/StockLauncher";
import { StockMoreSheet } from "@/features/stock/StockMoreSheet";
import { useState } from "react";
import { getVunaMethod, postVunaJsonMethod } from "@/services/frappeClient";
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
}));
jest.mock("@/features/restaurant/components/Sheet", () => ({
	Sheet: ({ children }: { children: React.ReactNode }) => children,
}));
const mockRead = jest.mocked(getVunaMethod);
const mockWrite = jest.mocked(postVunaJsonMethod);
beforeEach(() => jest.resetAllMocks());
it("opens stock from More without unmounting the stock workspace when More closes", async () => {
	mockRead.mockResolvedValue({warehouse:"Depot",can_request:true,can_create_entry:false});
	function Harness() {
		const [open, show] = useState(true);
		return <StockMoreSheet profile="Ruiru Depot" visible={open} onClose={()=>show(false)} />;
	}
	const s = await render(<Harness />);
	await fireEvent.press(await s.findByText("Stock"));
	expect(await s.findByText("New material request")).toBeTruthy();
	expect(s.queryByText("Stock")).toBeNull();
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
				{ name: "MILK", item_name: "Fresh Milk", stock_uom: "Nos", rate: 20 },
			];
		throw Error(method);
	});
	mockWrite.mockResolvedValue({
		name: "STE-1",
		modified: "v1",
		docstatus: 0,
		can_submit: false,
	});
	const s = await render(<StockLauncher profile="Ruiru Depot" />);
	await fireEvent.press(await s.findByText("Stock"));
	expect(s.queryByText("New material request")).toBeNull();
	await fireEvent.press(s.getByText("New stock entry"));
	await fireEvent.press(await s.findByText("Stock entry type: Select"));
	await fireEvent.press(s.getByText("Depot Receipt"));
	await fireEvent.changeText(s.getByDisplayValue(""), "MILK");
	await fireEvent.press(await s.findByText("Fresh Milk · MILK"));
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
			inputs: [{ item_code: "MILK", qty: 1 }],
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
	const s = await render(<StockLauncher profile="Ruiru Depot" />);
	await fireEvent.press(await s.findByText("Stock"));
	expect(s.queryByText("New stock entry")).toBeNull();
	await fireEvent.press(s.getByText("New material request"));
	await fireEvent.changeText(s.getByDisplayValue(""), "Toner");
	await fireEvent.press(await s.findByText("Colored Toner · 001"));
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
