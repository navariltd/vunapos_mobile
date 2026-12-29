import { cleanup, fireEvent, render } from "@testing-library/react-native";
import { Alert } from "react-native";
import { ReturnItemSelector } from "@/features/returns/ReturnItemSelector";
import { returnForm, returnSelectionIssue } from "@/features/returns/model";
jest.mock("@/theme/useSellingPalette", () => ({
	useSellingPalette: () => ({
		surface: "white",
		background: "white",
		primary: "orange",
	}),
}));
jest.mock("react-native-paper", () => {
	const { Text, TextInput, Pressable } = jest.requireActual("react-native");
	const Button = ({ children, onPress, disabled, accessibilityLabel }: any) => (
		<Pressable
			accessibilityLabel={accessibilityLabel || children}
			onPress={onPress}
			disabled={disabled}
		>
			<Text>{children}</Text>
		</Pressable>
	);
	return { Text, TextInput, Button, IconButton: Button };
});
jest.mock("@/features/pos/components/PosItemSearch", () => ({
	PosItemSearch: () => null,
}));
jest.mock("@/features/pos/components/PosItemCard", () => ({
	PosItemCard: ({ item, onAdd }: any) => {
		const { Pressable, Text } = jest.requireActual("react-native");
		return (
			<Pressable accessibilityLabel={`Add ${item.index}`} onPress={onAdd}>
				<Text>{item.item_name}</Text>
			</Pressable>
		);
	},
}));
jest.mock("@/features/pos/components/PosItemListRow", () => ({
	PosItemListRow: () => null,
}));
jest.mock("@/features/pos/components/PosSellingWorkspace", () => ({
	PosSellingWorkspace: ({ data, renderItem, onOpenCart }: any) => {
		const { View, Pressable, Text } = jest.requireActual("react-native");
		return (
			<View>
				{data.map((item: any) => (
					<View key={item.index}>{renderItem({ item })}</View>
				))}
				<Pressable onPress={onOpenCart}>
					<Text>Open cart</Text>
				</Pressable>
			</View>
		);
	},
}));
jest.mock("@/features/pos/components/PosCartDrawer", () => ({
	PosCartDrawer: ({ children }: any) => children,
}));
jest.mock("@/features/pos/components/PosCartLayout", () => ({
	PosCartBody: ({ children }: any) => children,
	PosCartFooter: ({ children }: any) => children,
}));
jest.mock("@/features/pos/components/PosBarcodeScannerModal", () => ({
	PosBarcodeScannerModal: () => null,
}));
jest.mock("@/features/pos/components/QuantityStepper", () => ({
	QuantityStepper: ({ name, value, onIncrease, onChangeText }: any) => {
		const { TextInput, Pressable, Text, View } =
			jest.requireActual("react-native");
		return (
			<View>
				<TextInput
					accessibilityLabel={`Quantity for ${name}`}
					value={value}
					onChangeText={onChangeText}
				/>
				<Pressable onPress={onIncrease}>
					<Text>Increase</Text>
				</Pressable>
			</View>
		);
	},
}));
const item = {
	source_document_type: "Stock Entry",
	source_document: "Receipt",
	source_item: "ROW-1",
	item_code: "MILK",
	item_name: "Milk",
	requested_return_qty: 2,
	uom: "Carton",
	batch_no: "B1",
};
afterEach(async () => {
	await cleanup();
	jest.restoreAllMocks();
});
it("keeps duplicate source items separate and confirms only the intended row", async () => {
	const initial = returnForm({
		items: [item, { ...item, source_item: "ROW-2", batch_no: "B2" }],
		sources: [],
	}).rows;
	const confirm = jest.fn(),
		screen = await render(
			<ReturnItemSelector
				initial={initial}
				source="Receipt"
				disabled={false}
				onCancel={jest.fn()}
				onConfirm={confirm}
			/>,
		);
	await fireEvent.press(screen.getByLabelText("Add 1"));
	await fireEvent.press(screen.getByText("Open cart"));
	expect(confirm).not.toHaveBeenCalled();
	expect(initial.map((row) => row.quantity)).toEqual(["0", "0"]);
	await fireEvent.press(screen.getByText("Confirm items"));
	expect(confirm.mock.calls[0][0].map((row: any) => row.quantity)).toEqual([
		"0",
		"1",
	]);
});
it("rejects excessive quantities and keeps the last valid selection", async () => {
	const initial = returnForm({ items: [item], sources: [] }).rows;
	initial[0].quantity = "2";
	const alert = jest.spyOn(Alert, "alert"),
		confirm = jest.fn();
	const screen = await render(
		<ReturnItemSelector
			initial={initial}
			source="Receipt"
			disabled={false}
			onCancel={jest.fn()}
			onConfirm={confirm}
		/>,
	);
	await fireEvent.press(screen.getByText("Open cart"));
	await fireEvent.press(screen.getByText("Increase"));
	expect(alert).toHaveBeenCalledWith(
		"Quantity unavailable",
		expect.stringContaining("Only 2 Carton"),
	);
	await fireEvent.press(screen.getByText("Confirm items"));
	expect(confirm.mock.calls[0][0][0].quantity).toBe("2");
});
it("cancels local edits without changing the parent rows", async () => {
	const initial = returnForm({ items: [item], sources: [] }).rows;
	initial[0].quantity = "1";
	const cancel = jest.fn(),
		confirm = jest.fn(),
		screen = await render(
			<ReturnItemSelector
				initial={initial}
				source="Receipt"
				disabled={false}
				onCancel={cancel}
				onConfirm={confirm}
			/>,
		);
	await fireEvent.press(screen.getByText("Open cart"));
	await fireEvent.press(screen.getByText("Increase"));
	await fireEvent.press(screen.getByLabelText("Cancel item selection"));
	expect(cancel).toHaveBeenCalled();
	expect(confirm).not.toHaveBeenCalled();
	expect(initial[0].quantity).toBe("1");
});
it("validates source serial identity and stock-unit equivalent", () => {
	const rows = returnForm({
		items: [{ ...item, serial_no: "S1\nS2", conversion_factor: 2 }],
		sources: [],
	}).rows;
	rows[0].quantity = "1";
	expect(returnSelectionIssue(rows)).toBe("");
	rows[0].serials = "S1\nS1";
	expect(returnSelectionIssue(rows)).toContain("serial numbers");
});
