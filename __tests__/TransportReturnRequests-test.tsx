import {
	act,
	cleanup,
	fireEvent,
	render,
	waitFor,
} from "@testing-library/react-native";
import { ReturnRequests } from "@/features/returns/ReturnRequests";
import { ReturnHistory } from "@/features/returns/ReturnHistory";
import { ReturnSourcePicker } from "@/features/returns/ReturnSourcePicker";
import { router } from "expo-router";
jest.mock("expo-router",()=>({router:{push:jest.fn()}}));
jest.mock("@/features/returns/ReturnItemSelector", () => ({
	ReturnItemSelector: ({ initial, disabled, onConfirm, onCancel }: any) => {
		const { useState } = jest.requireActual("react");
		const { View, Text, TextInput, Pressable } =
			jest.requireActual("react-native");
		const [rows, setRows] = useState(initial.map((row: any) => ({ ...row })));
		return (
			<View>
				{rows.map((row: any, i: number) => (
					<TextInput
						key={i}
						accessibilityLabel={`Return quantity for ${row.item.item_name}`}
						value={row.quantity}
						onChangeText={(quantity: string) =>
							setRows(
								rows.map((old: any, j: number) =>
									i === j ? { ...old, quantity } : old,
								),
							)
						}
					/>
				))}
				<Pressable disabled={disabled} onPress={() => onConfirm(rows)}>
					<Text>Confirm items</Text>
				</Pressable>
				<Pressable onPress={onCancel}>
					<Text>Cancel selection</Text>
				</Pressable>
			</View>
		);
	},
}));

const mockRead = jest.fn(),
	mockWrite = jest.fn(),
	mockInvalidate = jest.fn();
let mockOnline = true;
jest.mock("@/features/auth/AppSessionProvider", () => ({
	useAppSession: () => ({
		companyUrl: "https://example.test",
		sessionId: "test-session",
		invalidateSession: mockInvalidate,
	}),
}));
jest.mock("@/services/NetworkStatusProvider", () => ({
	useNetworkStatus: () => ({ isOnline: mockOnline }),
}));
jest.mock("@/services/frappeClient", () => ({
	getVunaMethod: (...args: unknown[]) => mockRead(...args),
	postVunaJsonMethod: (...args: unknown[]) => mockWrite(...args),
	FrappeClientError: class extends Error {},
}));
jest.mock("@/theme/useSellingPalette", () => ({
	useSellingPalette: () => ({ surface: "white", error: "red" }),
}));
jest.mock("react-native-safe-area-context", () => ({
	SafeAreaView: jest.requireActual("react-native").View,
	useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("react-native-paper", () => {
	const { Text, TextInput, View, Pressable } =
		jest.requireActual("react-native");
	const Button = ({ children, onPress, disabled, accessibilityLabel }: any) => (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel || children}
			disabled={disabled}
			onPress={onPress}
		>
			<Text>{children}</Text>
		</Pressable>
	);
	return {
		Text,
		TextInput: ({ label, ...props }: any) => (
			<TextInput accessibilityLabel={label} {...props} />
		),
		Button,
		IconButton: Button,
		RadioButton: {
			Group: ({ children, onValueChange }: any) => <View>{require("react").Children.map(children, (child: any) => require("react").cloneElement(child, { onValueChange }))}</View>,
			Item: ({ label, value, onValueChange }: any) => <Pressable onPress={() => onValueChange(value)}><Text>{label}</Text></Pressable>,
		},
		ActivityIndicator: () => <Text>Loading</Text>,
		List: {
			Item: ({ title, description, onPress, disabled }: any) => (
				<Pressable
					accessibilityLabel={title}
					onPress={onPress}
					disabled={disabled}
				>
					<Text>{title}</Text>
					<Text>{description}</Text>
				</Pressable>
			),
			Icon: View,
		},
	};
});
jest.mock("@/features/pos/components/PosCheckoutFieldsCard", () => ({
	PosCheckoutLinkComboBox: ({ field, value, onChange }: any) => {
		const { TextInput } = jest.requireActual("react-native");
		return (
			<TextInput
				accessibilityLabel={field.label}
				value={value}
				onChangeText={(value: string) => onChange(field.fieldname, value)}
			/>
		);
	},
}));
jest.mock("@/features/stock/StockDocumentUi", () => {
	const { View, Text, Pressable } = jest.requireActual("react-native");
	return {
		StockSection: ({ title, children }: any) => (
			<View>
				<Text>{title}</Text>
				{children}
			</View>
		),
		StockFooter: View,
		StockItems: () => null,
		StockStatus: ({ label }: any) => <Text>{label}</Text>,
		StockValue: () => null,
		StockActions: ({ actions, disabled, onChoose }: any) => (
			<View>
				{actions.map((action: any) => (
					<Pressable
						key={action.action}
						disabled={disabled}
						accessibilityLabel={action.action}
						onPress={() => onChoose(action)}
					>
						<Text>{action.action}</Text>
					</Pressable>
				))}
			</View>
		),
	};
});
const props = {
	profile: "Till",
	context: "Customer" as const,
	sourceDoctype: "Sales Invoice",
	sourceName: "INV-1",
};
const item = {
	source_document_type: "Sales Invoice",
	source_document: "INV-1",
	source_item: "ROW-1",
	item_name: "Milk",
	item_code: "MILK",
	requested_return_qty: 5,
	uom: "Carton",
};
const record = {
	name: "RET-1",
	status: "Draft",
	modified: "revision-1",
	docstatus: 0,
	items: [{ ...item, requested_return_qty: 2, return_reason_notes: "Damaged" }],
	sources: [],
	return_warehouse: "Returns",
	delivery_method: "Customer delivery",
	can_edit: true,
	can_submit: false,
	actions: [],
};
beforeEach(() => {
	mockOnline = true;
	mockRead.mockReset();
	mockWrite.mockReset();
	mockRead.mockImplementation(async (_url, _session, method) =>
		method.endsWith("capabilities")
			? { customer: true, depot: true }
			: method.endsWith("for_source")
			  ? []
			  : method.endsWith("preview")
			    ? { items: [item], sources: [] }
			    : record,
	);
	mockWrite.mockResolvedValue(record);
});
afterEach(async () => cleanup());

it("selects an eligible source before opening the shared item cart, without saving", async () => {
	mockRead.mockImplementation(async (_url,_session,method) => method.endsWith("capabilities") ? {customer:true,depot:true} : method.endsWith("sources") ? [{name:"INV-1",doctype:"Sales Invoice",customer_name:"ABC",posting_date:"2026-12-28"}] : method.endsWith("preview") ? {items:[item],sources:[]} : []);
	const screen=await render(<ReturnSourcePicker profile="Till" contexts={["Customer","Depot"]} onClose={jest.fn()}/>);
	await fireEvent.press(await screen.findByText("INV-1"));
	await screen.findByText("Confirm items");
	expect(mockRead).toHaveBeenCalledWith(expect.anything(),expect.anything(),"vunapos.api.return_requests.preview",expect.objectContaining({context:"Customer",source_doctype:"Sales Invoice",source_name:"INV-1"}),undefined);
	expect(mockWrite).not.toHaveBeenCalled();
});

it("browses draft and submitted requests with server-side search", async () => {
	mockRead.mockImplementation(async (_url,_session,method,args) => method.endsWith("capabilities") ? {customer:true,depot:true} : [{name:args.docstatus === "1" ? "RET-SUBMITTED" : "RET-DRAFT",status:args.docstatus === "1" ? "Submitted":"Draft",return_context:"Depot",vunapos_return_source:"STE-SOURCE",initiation_date:"2026-12-28"}]);
	const screen = await render(<ReturnHistory profile="Till"/>);
	await screen.findByText("RET-DRAFT");
	await fireEvent.press(screen.getByLabelText("Return request filters"));
	await fireEvent.press(screen.getByText("Submitted"));
	await fireEvent.press(screen.getByText("Apply"));
	await screen.findByText("RET-SUBMITTED");
	expect(screen.queryByText("RET-DRAFT")).toBeNull();
	await fireEvent.changeText(screen.getByLabelText("Search requests"),"ABC");
	await waitFor(()=>expect(mockRead).toHaveBeenCalledWith(expect.anything(),expect.anything(),"vunapos.api.return_requests.history",expect.objectContaining({pos_profile:"Till",docstatus:"1",query:"ABC",start:"0"}),expect.anything()));
});

it("opens a history request and creates only its stock draft", async () => {
	const submitted = {...record,docstatus:1,can_edit:false,can_create_stock_entry:true};
	mockRead.mockImplementation(async (_url,_session,method) => method.endsWith("capabilities") ? {customer:true,depot:true} : method.endsWith("for_source") ? [] : submitted);
	mockWrite.mockResolvedValue({...submitted,can_create_stock_entry:false,stock_entries:[{name:"STE-1",docstatus:0,can_open:true}]});
	const screen = await render(<ReturnRequests {...props} initialName="RET-1"/>);
	await fireEvent.press(await screen.findByText("Create material transfer"));
	await waitFor(()=>expect(mockWrite).toHaveBeenCalledTimes(1));
	expect(mockWrite.mock.calls[0][2]).toBe("vunapos.api.return_requests.create_stock_entry");
	expect(mockWrite.mock.calls[0][3]).toMatchObject({name:"RET-1",modified:"revision-1"});
	expect(router.push).toHaveBeenCalledWith({pathname:"/stock-document",params:{kind:"entry",name:"STE-1",edit:"1"}});
	expect(screen.queryByText("Create material transfer")).toBeNull();
});

it("does not expose creation when the profile capability is disabled", async () => {
	mockRead.mockResolvedValue({ customer: false, depot: false });
	const screen = await render(<ReturnRequests {...props} />);
	await waitFor(() => expect(mockRead).toHaveBeenCalled());
	expect(screen.queryByText("Request return")).toBeNull();
	expect(mockWrite).not.toHaveBeenCalled();
});
it("saves a draft through the shared endpoint without submitting it", async () => {
	const screen = await render(<ReturnRequests {...props} />);
	await fireEvent.press(await screen.findByText("Request return"));
	await screen.findByLabelText("Return quantity for Milk");
	await fireEvent.changeText(
		screen.getByLabelText("Return quantity for Milk"),
		"2",
	);
	expect(screen.queryByText("Save")).toBeNull();
	await fireEvent.press(screen.getByText("Confirm items"));
	await fireEvent.changeText(screen.getByLabelText("Reason"), "Damaged");
	await fireEvent.changeText(
		screen.getByLabelText("Return warehouse"),
		"Returns",
	);
	await fireEvent.changeText(
		screen.getByLabelText("Delivery method"),
		"Customer delivery",
	);
	await fireEvent.press(screen.getByText("Save"));
	await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
	expect(mockWrite.mock.calls[0][2]).toBe("vunapos.api.return_requests.save");
	expect(mockWrite.mock.calls[0][3]).toMatchObject({
		pos_profile: "Till",
		source_name: "INV-1",
		items: [expect.objectContaining({ qty: 2, reason: "Damaged" })],
	});
});
it("blocks over-allocation before sending a save", async () => {
	const screen = await render(<ReturnRequests {...props} />);
	await fireEvent.press(await screen.findByText("Request return"));
	await fireEvent.changeText(
		await screen.findByLabelText("Return quantity for Milk"),
		"6",
	);
	await fireEvent.press(screen.getByText("Confirm items"));
	await fireEvent.press(screen.getByText("Save"));
	await screen.findByText(
		"Return quantity for Milk exceeds the available quantity.",
	);
	expect(mockWrite).not.toHaveBeenCalled();
});
it("edits a draft using its revision and existing reasons", async () => {
	mockRead.mockImplementation(async (_url, _session, method) =>
		method.endsWith("capabilities")
			? { customer: true }
			: method.endsWith("for_source")
			  ? [{ name: "RET-1", status: "Draft" }]
			  : method.endsWith("preview")
			    ? { items: [item], sources: [] }
			    : record,
	);
	const screen = await render(<ReturnRequests {...props} />);
	await fireEvent.press(await screen.findByLabelText("RET-1"));
	await fireEvent.press(await screen.findByText("Edit draft"));
	await fireEvent.press(await screen.findByText("Edit items"));
	await screen.findByLabelText("Return quantity for Milk");
	await fireEvent.changeText(
		screen.getByLabelText("Return quantity for Milk"),
		"4",
	);
	await fireEvent.press(screen.getByText("Cancel selection"));
	await fireEvent.press(screen.getByText("Save"));
	await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
	expect(mockWrite.mock.calls[0][3]).toMatchObject({
		name: "RET-1",
		modified: "revision-1",
		items: [expect.objectContaining({ qty: 2, reason: "Damaged" })],
	});
});
it("preserves the form offline and prevents saving", async () => {
	const screen = await render(<ReturnRequests {...props} />);
	await fireEvent.press(await screen.findByText("Request return"));
	await screen.findByLabelText("Return quantity for Milk");
	await fireEvent.press(screen.getByText("Cancel selection"));
	mockOnline = false;
	await screen.rerender(<ReturnRequests {...props} />);
	expect(screen.getByText("Save")).toBeDisabled();
	expect(
		screen.getByText("Reconnect to continue. Your form is still here."),
	).toBeTruthy();
	expect(mockWrite).not.toHaveBeenCalled();
});

it("reuses the same request key after an uncertain save and blocks repeated taps", async () => {
	mockWrite.mockRejectedValueOnce(
		new Error("Connection lost; retry to check the saved draft"),
	);
	const screen = await render(<ReturnRequests {...props} />);
	await fireEvent.press(await screen.findByText("Request return"));
	await fireEvent.changeText(
		await screen.findByLabelText("Return quantity for Milk"),
		"1",
	);
	await fireEvent.press(screen.getByText("Confirm items"));
	await fireEvent.changeText(screen.getByLabelText("Reason"), "Damaged");
	await fireEvent.changeText(
		screen.getByLabelText("Return warehouse"),
		"Returns",
	);
	await fireEvent.changeText(
		screen.getByLabelText("Delivery method"),
		"Customer delivery",
	);
	await fireEvent.press(screen.getByText("Save"));
	await screen.findByText("Connection lost; retry to check the saved draft");
	const firstKey = mockWrite.mock.calls[0][3].idempotency_key;
	let resolveSave: ((value: typeof record) => void) | undefined;
	mockWrite.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				resolveSave = resolve;
			}),
	);
	await fireEvent.press(screen.getByText("Save"));
	await fireEvent.press(screen.getByText("Save"));
	expect(mockWrite).toHaveBeenCalledTimes(2);
	expect(mockWrite.mock.calls[1][3].idempotency_key).toBe(firstKey);
	await act(async () => resolveSave?.(record));
});

it("uses the permitted workflow action without adding a separate Submit", async () => {
	const workflowRecord = {
		...record,
		actions: [
			{ action: "Send for approval", next_state: "Pending", next_docstatus: 0 },
		],
	};
	mockRead.mockImplementation(async (_url, _session, method) =>
		method.endsWith("capabilities")
			? { customer: true }
			: method.endsWith("for_source")
			  ? [{ name: "RET-1", status: "Draft" }]
			  : workflowRecord,
	);
	const screen = await render(<ReturnRequests {...props} />);
	await fireEvent.press(await screen.findByLabelText("RET-1"));
	await screen.findByText("Send for approval");
	expect(screen.queryByText("Submit request")).toBeNull();
	await fireEvent.press(screen.getByText("Send for approval"));
	await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
	expect(mockWrite.mock.calls[0][2]).toBe(
		"vunapos.api.return_requests.perform_action",
	);
	expect(mockWrite.mock.calls[0][3]).toMatchObject({
		name: "RET-1",
		modified: "revision-1",
		action: "Send for approval",
	});
});
