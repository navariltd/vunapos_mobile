import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react-native";
import { VisitGateway } from "@/features/restaurant/components/VisitGateway";
import { restaurantWrite } from "@/features/restaurant/api/restaurantClient";
import type { SessionBillDTO } from "@/features/restaurant/types";
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockStorage = new Map<string, string>();
beforeEach(() => { mockStorage.clear(); jest.clearAllMocks(); });
jest.mock("expo-sqlite/kv-store", () => ({
	getItemSync: (k: string) => mockStorage.get(k) ?? null,
	setItemSync: (k: string, v: string) => mockStorage.set(k, v),
	removeItemSync: (k: string) => mockStorage.delete(k),
}));
jest.mock("@/features/restaurant/api/restaurantClient", () => ({
	...jest.requireActual("@/features/restaurant/api/restaurantClient"),
	restaurantWrite: jest.fn(),
}));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
	useRestaurant: () => ({
		connection: { companyUrl: "site", sessionId: "sid" },
		posProfile: "Cashier",
		shift: { cashier: "Jane" },
		currency: "KES",
		shiftReady: true,
		canTakePayment: true,
		currencyPrecision: 2,
		paymentModes: [{ mode_of_payment: "Mobile", payment_gateway: "G" }],
	}),
}));
it("after restarting, recovery only looks up the original key; it never sends a second prompt", async () => {
	const key = JSON.stringify([
		"visit-gateway-v1",
		"site",
		"Cashier",
		"Jane",
		"VISIT",
	]);
	mockStorage.set(key, "request-key");
	jest
		.mocked(restaurantWrite)
		.mockResolvedValue({ link: "G1", status: "Paid" });
	const bill = {
		invoice: { totals: { grand_total: 400 } },
		session: { name: "VISIT" },
		fingerprint: "current",
	} as SessionBillDTO;
	const refresh = jest.fn().mockResolvedValue(undefined);
	await render(
		<VisitGateway
			bill={bill}
			refresh={refresh}
			onBusy={jest.fn()}
			onUncertain={jest.fn()}
		/>,
	);
	await fireEvent.press(screen.getByText("Recover original payment request"));
	await waitFor(() => expect(refresh).toHaveBeenCalled());
	expect(
		jest.mocked(restaurantWrite).mock.calls.map((call) => call.slice(1)),
	).toEqual([
		[
			"lookup_session_payment",
			{ session: "VISIT", pos_profile: "Cashier", request_key: "request-key" },
		],
	]);
	expect(mockStorage.size).toBe(0);
});

it("requires a handover reason before submitting and retains the receipt context", async () => {
	const bill = { invoice: { totals: { grand_total: 400 } }, session: { name: "VISIT" }, fingerprint: "current",
		gateway_links: [{ name: "G1", amount: 100, status: "Paid", mode_of_payment: "Mobile", handover_required: true, can_handover: true }],
	} as SessionBillDTO;
	jest.mocked(restaurantWrite).mockResolvedValue({});
	await render(<VisitGateway bill={bill} refresh={jest.fn().mockResolvedValue(undefined)} onBusy={jest.fn()} onUncertain={jest.fn()} />);
	await fireEvent.press(screen.getByText("Gateway payment"));
	await fireEvent.press(screen.getByText("Take over this receipt"));
	expect(screen.getByText("Enter a reason for the handover.")).toBeTruthy();
	expect(restaurantWrite).not.toHaveBeenCalled();
	await fireEvent.changeText(screen.getByLabelText("Handover reason for G1"), " Till changed ");
	expect(screen.queryByText("Enter a reason for the handover.")).toBeNull();
	await fireEvent.press(screen.getByText("Take over this receipt"));
	await waitFor(() => expect(restaurantWrite).toHaveBeenCalledWith(expect.anything(), "handover_session_payment", {
		link: "G1", session: "VISIT", pos_profile: "Cashier", reason: "Till changed",
	}));
});
it("keeps handover unavailable for a stale bill", async () => {
	const bill = { invoice: { totals: { grand_total: 400 } }, session: { name: "VISIT" }, fingerprint: "current",
		gateway_links: [{ name: "G1", amount: 100, status: "Paid", mode_of_payment: "Mobile", handover_required: true, can_handover: true }],
	} as SessionBillDTO;
	await render(<VisitGateway bill={bill} stale refresh={jest.fn().mockResolvedValue(undefined)} onBusy={jest.fn()} onUncertain={jest.fn()} />);
	await fireEvent.press(screen.getByText("Gateway payment"));
	await fireEvent.press(screen.getByText("Take over this receipt"));
	expect(restaurantWrite).not.toHaveBeenCalled();
});
it("uses the shared gateway frame and locks the attempt while sending", async () => {
	let finish!: () => void;
	jest.mocked(restaurantWrite).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({}); }));
	const bill = { invoice: { totals: { grand_total: 400 } },
		session: { name: "VISIT", customer: "CUST", currency: "KES" }, fingerprint: "current" } as SessionBillDTO;
	await render(<VisitGateway bill={bill} refresh={jest.fn().mockResolvedValue(undefined)} onBusy={jest.fn()} onUncertain={jest.fn()} />);
	await fireEvent.press(screen.getByText("Gateway payment"));
	expect(screen.getByText("M-PESA payment")).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: "Mobile" }));
	await fireEvent.changeText(screen.getByDisplayValue(""), "0712345678");
	await fireEvent.press(screen.getByText("Send payment request"));
	expect(screen.getByLabelText("Close gateway payment").props.accessibilityState.disabled).toBe(true);
	expect(restaurantWrite).toHaveBeenCalledTimes(1);
	expect(restaurantWrite).toHaveBeenCalledWith(expect.anything(), "vunapos.api.gateway.initiate_stk_gateway_payment",
		expect.objectContaining({ amount: 400, restaurant_session: "VISIT", bill_fingerprint: "current" }));
	await act(async () => finish());
	await waitFor(() => expect(mockStorage.size).toBe(0));
});
