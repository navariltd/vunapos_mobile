import { act, fireEvent, render } from "@testing-library/react-native";
import { Alert } from "react-native";
import { CheckoutQueue } from "@/features/pos/components/CheckoutQueue";
import { getVunaMethod, postVunaMethod } from "@/services/frappeClient";

jest.mock("expo-router", () => ({ useIsFocused: () => true }));
jest.mock("@/features/auth/AppSessionProvider", () => ({
	useAppSession: () => ({ companyUrl: "site", sessionId: "sid" }),
}));
let mockOnline = true;
jest.mock("@/services/NetworkStatusProvider", () => ({
	useNetworkStatus: () => ({ isOnline: mockOnline }),
}));
jest.mock("@/services/frappeClient", () => ({
	getVunaMethod: jest.fn(),
	postVunaMethod: jest.fn(),
}));
jest.mock("@/theme/AppearanceProvider", () => ({
	useAppearance: () => ({ palette: {} }),
}));
jest.mock("@/sync/realtimeInvalidation", () => ({
	registerRealtimeRefresh: () => () => {},
}));
const screen = <CheckoutQueue profile="Depot" currency="KES" precision={2} />;
const rows = ["Failed", "Queued", "Processing", "Requires Review"].map(
	(queue_status, i) => ({
		name: "INV-" + i,
		queue_status,
		queue_attempts: 1,
		grand_total: 100,
	}),
);
beforeEach(() => {
	jest.clearAllMocks();
	jest.mocked(getVunaMethod).mockReset();
	jest.mocked(postVunaMethod).mockReset();
	mockOnline = true;
});
afterEach(() => jest.restoreAllMocks());
test("only failed invoices offer retry, which submits the existing invoice and refreshes its status", async () => {
	jest.mocked(getVunaMethod).mockResolvedValueOnce(rows).mockResolvedValue([]);
	jest.mocked(postVunaMethod).mockResolvedValue({});
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const ui = await render(screen);
	const button = await ui.findByText("Retry submission");
	expect(ui.getAllByText("Retry submission")).toHaveLength(1);
	await fireEvent.press(button);
	expect(postVunaMethod).not.toHaveBeenCalled();
	await act(async () => {
		alert.mock.calls[0][2]?.[1].onPress?.();
	});
	expect(postVunaMethod).toHaveBeenCalledTimes(1);
	expect(postVunaMethod).toHaveBeenCalledWith(
		"site",
		"sid",
		"vunapos.api.sales.retry_queued_invoice",
		{ pos_profile: "Depot", invoice_name: "INV-0" },
	);
	expect(
		await ui.findByText("No invoices are waiting for submission or review."),
	).toBeTruthy();
});
test("shows server rejection and reloads rather than retrying automatically", async () => {
	jest.mocked(getVunaMethod).mockResolvedValueOnce(rows).mockResolvedValue([]);
	jest.mocked(postVunaMethod).mockRejectedValue(Error("Not permitted"));
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const ui = await render(screen);
	await fireEvent.press(await ui.findByText("Retry submission"));
	await act(async () => {
		alert.mock.calls[0][2]?.[1].onPress?.();
	});
	expect(await ui.findByText(/Not permitted/)).toBeTruthy();
	expect(postVunaMethod).toHaveBeenCalledTimes(1);
	expect(getVunaMethod).toHaveBeenCalledTimes(2);
});
test("offline queue cannot retry or show another shift's cached data", async () => {
	mockOnline = false;
	const ui = await render(screen);
	expect(ui.getByText(/Reconnect/)).toBeTruthy();
	expect(getVunaMethod).not.toHaveBeenCalled();
	expect(ui.queryByText("Retry submission")).toBeNull();
});
