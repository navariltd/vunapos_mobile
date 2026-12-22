import { fireEvent, render } from "@testing-library/react-native";
import storage from "expo-sqlite/kv-store";
import { ShiftCashDrops } from "@/features/pos/components/ShiftCashDrops";
import { prepareDrop } from "@/features/pos/cashDrops";
import { getFrappeMethod, postFrappeJsonMethod } from "@/services/frappeClient";

jest.mock("expo-sqlite/kv-store", () => ({
	getItemSync: jest.fn(),
	setItemSync: jest.fn(),
	removeItemSync: jest.fn(),
}));
jest.mock("@/services/frappeClient", () => ({
	...jest.requireActual("@/services/frappeClient"),
	postFrappeJsonMethod: jest.fn(),
	getFrappeMethod: jest.fn(),
}));
jest.mock("@/features/auth/AppSessionProvider", () => ({
	useAppSession: () => ({ companyUrl: "test-site", sessionId: "test-session" }),
}));
jest.mock("@/services/NetworkStatusProvider", () => ({
	useNetworkStatus: () => ({ isOnline: true }),
}));
jest.mock("@/theme/AppearanceProvider", () => ({
	useAppearance: () => ({ palette: {} }),
}));
jest.mock("react-native-safe-area-context", () => ({
	SafeAreaView: jest.requireActual("react-native").View,
	useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const preview = {
	opening_entry: "OPEN-1",
	pos_profile: "Till",
	cashier: "Cashier",
	cash_drop_controls: {
		mode: "Cash",
		safe: "Branch Safe",
		can_bank: false,
		requires_pin: true,
	},
	payments: [{ mode_of_payment: "Cash", expected_amount: 0 }],
	cash_drops: [
		{ name: "DROP-1", mode_of_payment: "Cash", amount: 15, status: "In safe" },
	],
};
test("cash drop identifies the invalid field and clears feedback when edited", async () => {
 jest.mocked(storage.getItemSync).mockReturnValue(null);
 const ui = await render(<ShiftCashDrops currency="KES" precision={2} disabled={false}
   onRecorded={jest.fn()} preview={{...preview,payments:[{mode_of_payment:"Cash",expected_amount:100}]}} />);
 await fireEvent.press(ui.getByText("Cash drop"));
 await fireEvent.press(ui.getByText("Continue"));
 expect(ui.getByText("Enter a positive amount using the currency precision.")).toBeTruthy();
 expect(postFrappeJsonMethod).not.toHaveBeenCalled();
 await fireEvent.changeText(ui.getAllByDisplayValue("")[0], "10");
 expect(ui.queryByText("Enter a positive amount using the currency precision.")).toBeNull();
 await fireEvent.press(ui.getByText("Continue"));
 expect(ui.getByText(/Enter the receiver’s name/)).toBeTruthy();
 expect(postFrappeJsonMethod).not.toHaveBeenCalled();
});
afterEach(() => {
	jest.restoreAllMocks();
	jest.clearAllMocks();
});
test("without movement permission a cashier can see shift history but not record a drop", async () => {
	const ui = await render(
		<ShiftCashDrops
			currency="KES"
			precision={2}
			disabled={false}
			onRecorded={jest.fn()}
			preview={{ ...preview, cash_drop_controls: null }}
		/>,
	);
	expect(ui.queryByText("Cash drop")).toBeNull();
	expect(ui.queryByText("Bank deposit")).toBeNull();
	await fireEvent.press(ui.getByText("Show shift drops (1)"));
	expect(ui.getByText(/DROP-1.*In safe/)).toBeTruthy();
});

test("banks multiple cashiers’ handovers with one slip and reuses the original request after a lost response", async () => {
	const journal = new Map<string, string>();
	jest
		.mocked(storage.getItemSync)
		.mockImplementation((k) => journal.get(k) ?? null);
	jest.mocked(storage.setItemSync).mockImplementation((k, v) => {
		if (typeof v !== "string") throw Error("Expected a serialized deposit.");
		journal.set(k, v);
	});
	jest
		.mocked(storage.removeItemSync)
		.mockImplementation((k) => journal.delete(k));
	jest.mocked(getFrappeMethod).mockResolvedValue([
		{ name: "DROP-A", cashier: "Alice", pos_profile: "Till A", amount: 20.45 },
		{ name: "DROP-B", cashier: "Bob", pos_profile: "Till B", amount: 10.05 },
	]);
	jest
		.mocked(postFrappeJsonMethod)
		.mockRejectedValueOnce(Error("Timeout"))
		.mockResolvedValueOnce("PAY-1");
	const onBanked = jest.fn(),
		onRecorded = jest.fn();
	const screen = (
		<ShiftCashDrops
			currency="KES"
			precision={2}
			disabled={false}
			onRecorded={onRecorded}
			onBanked={onBanked}
			preview={{
				...preview,
				cash_drop_controls: {
					...preview.cash_drop_controls,
					bank: "Branch Bank",
					can_bank: true,
				},
			}}
		/>
	);
	const ui = await render(screen);
	await fireEvent.press(ui.getByText("Bank deposit"));
	await fireEvent.press(await ui.findByText("Continue"));
	expect(ui.getByText("Select at least one handover.")).toBeTruthy();
	expect(ui.getByText("Enter the bank slip reference.")).toBeTruthy();
	expect(postFrappeJsonMethod).not.toHaveBeenCalled();
	await fireEvent.press(await ui.findByRole("checkbox", { name: /DROP-A/ }));
	await fireEvent.press(ui.getByRole("checkbox", { name: /DROP-B/ }));
	await fireEvent.changeText(ui.getByDisplayValue(""), " SLIP-1 ");
	expect(ui.queryByText("Enter the bank slip reference.")).toBeNull();
	expect(ui.getByText(/2 selected.*30.50/)).toBeTruthy();
	await fireEvent.press(ui.getByText("Continue"));
	expect(postFrappeJsonMethod).not.toHaveBeenCalled();
	await fireEvent.press(ui.getByLabelText("Cancel cash movement confirmation"));
	expect(postFrappeJsonMethod).not.toHaveBeenCalled();
	expect(ui.getByDisplayValue(" SLIP-1 ")).toBeTruthy();
	await fireEvent.press(ui.getByText("Continue"));
	await fireEvent.press(ui.getByText("Confirm"));
	expect(ui.getByText(/Deposit not confirmed/)).toBeTruthy();
	const original = jest.mocked(postFrappeJsonMethod).mock.calls[0];
	expect(original).toEqual([
		"test-site",
		"test-session",
		"vunapos.api.cash_drops.record_deposit",
		{
			drops: ["DROP-A", "DROP-B"],
			pos_profile: "Till",
			reference: "SLIP-1",
			request_id: expect.any(String),
		},
	]);
	await ui.unmount();
	const resumed = await render(screen);
	await fireEvent.press(resumed.getByText("Review unconfirmed deposit"));
	await fireEvent.press(resumed.getByText("Retry same deposit"));
	await fireEvent.press(resumed.getByText("Retry"));
	expect(jest.mocked(postFrappeJsonMethod).mock.calls[1]).toEqual(original);
	expect(getFrappeMethod).toHaveBeenCalledTimes(1);
	expect(onBanked).toHaveBeenCalledTimes(1);
	expect(onRecorded).not.toHaveBeenCalled();
	expect(journal.size).toBe(0);
});
test("retry at zero drawer balance uses the original handover and does not persist the manager PIN", async () => {
	const cmd = prepareDrop("Till", "OPEN-1", "15", "Jane", "bag-1", 15, 2);
	jest.mocked(storage.getItemSync).mockReturnValue(JSON.stringify(cmd));
	jest.mocked(postFrappeJsonMethod).mockResolvedValue("DROP-1");
	const onRecorded = jest.fn();
	const ui = await render(
		<ShiftCashDrops
			currency="KES"
			precision={2}
			disabled={false}
			onRecorded={onRecorded}
			preview={preview}
		/>,
	);
	await fireEvent.press(ui.getByText("Review unconfirmed drop"));
	await fireEvent.press(ui.getByText("Retry same drop"));
	expect(ui.getByText("Enter the manager PIN.")).toBeTruthy();
	await fireEvent.changeText(ui.getByDisplayValue(""), "1234");
	await fireEvent.press(ui.getByText("Retry same drop"));
	await fireEvent.press(ui.getByText("Retry"));
	expect(postFrappeJsonMethod).toHaveBeenCalledWith(
		"test-site",
		"test-session",
		"vunapos.api.cash_drops.record_drop",
		{ ...cmd, pin: "1234" },
	);
	expect(storage.setItemSync).toHaveBeenCalledWith(
		expect.any(String),
		JSON.stringify(cmd),
	);
	expect(storage.removeItemSync).toHaveBeenCalled();
	expect(onRecorded).toHaveBeenCalledWith("Cash");
});
