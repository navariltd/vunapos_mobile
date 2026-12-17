import {
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { router } from "expo-router";
import { RestaurantOrdersScreen } from "@/features/restaurant/screens/RestaurantOrdersScreen";
import { elapsedLabel } from "@/features/restaurant/logic/timeLabels";

jest.mock("@shopify/flash-list", () => ({
	FlashList: jest.requireActual("react-native").FlatList,
}));
jest.mock("expo-router", () => ({ router: { navigate: jest.fn() } }));
jest.mock("@/components/feedback/ToastProvider", () => ({
	useToast: () => ({ warning: jest.fn() }),
}));
jest.mock("@/theme/AppearanceProvider", () => ({
	useAppearance: () => ({
		appearance: "light",
		palette: jest.requireActual("@/theme/tokens").lightPalette,
	}),
}));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({
	getLoggedUser: jest.fn().mockResolvedValue("cashier"),
}));
const mockRestaurant = {
	connection: {},
	settings: {
		kiosk_mode: true,
		service_types: [
			{ name: "Dine In", service_type_name: "Dine In", display_order: 1 },
			{ name: "Takeaway", service_type_name: "Takeaway", display_order: 2 },
		],
	},
};
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
	useRestaurant: () => mockRestaurant,
}));
const mockFloors = {
	floors: [
		{ name: "main", floor_name: "Main Hall", tables: [{ name: "t1" }] },
		{ name: "terrace", floor_name: "Terrace", tables: [] },
	],
};
jest.mock("@/features/restaurant/hooks/useFloorData", () => ({
	useFloorPlan: () => mockFloors,
}));
jest.mock("@/features/restaurant/hooks/useNow", () => ({
	useNow: () => new Date("2026-12-17T12:30:00"),
}));
const mockOrders = {
	isLoading: false,
	error: null,
	refresh: jest.fn(),
	data: [
		{
			name: "RS-1",
			restaurant_session: "RS-1",
			table: "t1",
			table_label: "4",
			service_type: "Dine In",
			customer: "Amina",
			waiter: "cashier",
			waiter_name: "Jane",
			opened_at: "2026-12-17 12:00:00",
			kiosk_status: "Awaiting Payment",
			preparation_status: "Ready",
			status: "Open",
		},
		{
			name: "RS-2",
			restaurant_session: "RS-2",
			table: null,
			service_type: "Takeaway",
			customer: "Brian",
			waiter: "other",
			waiter_name: "John",
			opened_at: "2026-12-17 12:10:00",
			status: "Open",
		},
	],
};
jest.mock("@/features/restaurant/hooks/useOpenOrders", () => ({
	useOpenOrders: () => mockOrders,
}));
jest.mock("@/features/restaurant/components/Sheet", () => ({
	Sheet: ({ visible, children, footer, onClose }: any) => {
		const { View, Button } = jest.requireActual("react-native");
		return visible ? (
			<View>
				{children}
				{footer}
				<Button title="Dismiss filters" onPress={onClose} />
			</View>
		) : null;
	},
}));

async function mount() {
	await render(
		<PaperProvider>
			<RestaurantOrdersScreen />
		</PaperProvider>,
	);
	await waitFor(() => expect(screen.getByText("Amina")).toBeTruthy());
}

describe("Open Orders presentation", () => {
	it("keeps identities and kitchen/payment states distinct, and opens the existing visit", async () => {
		await mount();
		expect(screen.getByText("Kitchen: Ready")).toBeTruthy();
		expect(screen.getByText("Awaiting payment")).toBeTruthy();
		expect(screen.getByText("Jane")).toBeTruthy();
		await fireEvent.press(screen.getByText("Amina"));
		expect(router.navigate).toHaveBeenCalledWith({
			pathname: "/(restaurant)/sell",
			params: { session: "RS-1", view: "orders" },
		});
	});

	it("discards dismissed filters and applies independent floor, service and owner choices together", async () => {
		await mount();
		await fireEvent.press(screen.getByLabelText("Filters"));
		await fireEvent.press(screen.getByRole("checkbox", { name: "My orders" }));
		await fireEvent.press(screen.getByText("Dismiss filters"));
		expect(screen.getByText("Brian")).toBeTruthy();
		await fireEvent.press(screen.getByLabelText("Filters"));
		await fireEvent.press(screen.getByRole("checkbox", { name: "My orders" }));
		await fireEvent.press(screen.getByLabelText("Select floor"));
		await fireEvent.press(screen.getByRole("radio", { name: "Main Hall" }));
		await fireEvent.press(screen.getByLabelText("Select service type"));
		await fireEvent.press(screen.getByRole("radio", { name: "Dine In" }));
		await fireEvent.press(screen.getByText("Apply"));
		expect(screen.getByLabelText("Filters (3)")).toBeTruthy();
		expect(screen.queryByText("Brian")).toBeNull();
		expect(screen.getByText("Amina")).toBeTruthy();
		await fireEvent.press(screen.getByLabelText("Filters (3)"));
		await fireEvent.press(screen.getByText("Clear"));
		// Clear changes only the filter draft until Apply.
		expect(screen.queryByText("Brian")).toBeNull();
		await fireEvent.press(screen.getByText("Apply"));
		expect(screen.getByText("Brian")).toBeTruthy();
	});

	it("formats elapsed time like web and tolerates missing or invalid server dates", () => {
		const now = new Date("2026-12-17T12:30:00");
		expect(elapsedLabel("2026-12-17 10:00:00.123456", now)).toBe("2 h 29 min");
		expect(elapsedLabel("2026-12-17 12:00:00", now)).toBe("30 min");
		expect(elapsedLabel(null, now)).toBeNull();
		expect(elapsedLabel("invalid", now)).toBeNull();
	});
});
