import {
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react-native";
import { VisitGateway } from "@/features/restaurant/components/VisitGateway";
import { restaurantWrite } from "@/features/restaurant/api/restaurantClient";
import type { SessionBillDTO } from "@/features/restaurant/types";
const mockStorage = new Map<string, string>();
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
