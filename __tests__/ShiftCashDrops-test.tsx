import { act, fireEvent, render } from "@testing-library/react-native";
import { Alert } from "react-native";
import storage from "expo-sqlite/kv-store";
import { ShiftCashDrops } from "@/features/pos/components/ShiftCashDrops";
import { prepareDrop } from "@/features/pos/cashDrops";
import { postFrappeJsonMethod } from "@/services/frappeClient";

jest.mock("expo-sqlite/kv-store", () => ({
	getItemSync: jest.fn(),
	setItemSync: jest.fn(),
	removeItemSync: jest.fn(),
}));
jest.mock("@/services/frappeClient", () => ({
	...jest.requireActual("@/services/frappeClient"),
	postFrappeJsonMethod: jest.fn(),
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
	expect(ui.queryByText("Record cash drop")).toBeNull();
	await fireEvent.press(ui.getByText("Show shift drops (1)"));
	expect(ui.getByText(/DROP-1.*In safe/)).toBeTruthy();
});
test("retry at zero drawer balance uses the original handover and does not persist the manager PIN", async () => {
	const cmd = prepareDrop("Till", "OPEN-1", "15", "Jane", "bag-1", 15, 2);
	jest.mocked(storage.getItemSync).mockReturnValue(JSON.stringify(cmd));
	jest.mocked(postFrappeJsonMethod).mockResolvedValue("DROP-1");
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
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
	await act(async () => {
		alert.mock.calls[0][2]?.[1].onPress?.();
	});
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
