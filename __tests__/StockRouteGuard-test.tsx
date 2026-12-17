import { render } from "@testing-library/react-native";
import { Text } from "react-native";
import { StockRouteGuard } from "@/features/shell/components/NavigationAccessBoundary";

let mockProfile: Record<string, unknown>;
let mockReady: boolean;
let mockCap: Record<string, boolean>;
jest.mock("@/sync/PosBootstrapSnapshot", () => ({
	useRootPosBootstrapSnapshot: () => ({
		data: {
			pos_profile: mockProfile,
			pos_session: { ready: mockReady, pos_profile: "Main" },
		},
	}),
}));
jest.mock("@/features/stock/StockLauncher", () => ({
	useStockAccess: () => ({ cap: mockCap, isOnline: true }),
	hasStockAccess: (cap: Record<string, boolean>) =>
		Object.values(cap).some(Boolean),
}));
jest.mock("@/features/pos/hooks/useSalespersonPin", () => ({
	useSalespersonPin: () => ({ session: null }),
}));
jest.mock("expo-router", () => ({
	Redirect: () => {
		const { Text } = require("react-native");
		return <Text>Redirected</Text>;
	},
}));

beforeEach(() => {
	mockProfile = { name: "Main" };
	mockReady = true;
	mockCap = { can_view_entries: true };
});
test.each([
	["entry", "Document"],
	["new-entry", "Redirected"],
	["request", "Redirected"],
	["invalid", "Redirected"],
])("checks access before mounting a %s deep link", async (kind, expected) => {
	const screen = await render(
		<StockRouteGuard kind={kind}>
			<Text>Document</Text>
		</StockRouteGuard>
	);
	expect(screen.getByText(expected)).toBeTruthy();
});
test.each(["closed", "locked", "kitchen"])(
	"preserves the %s workspace gate",
	async (gate) => {
		if (gate === "closed") mockReady = false;
		if (gate === "locked") mockProfile.enable_salesperson_pin = true;
		if (gate === "kitchen")
			Object.assign(mockProfile, {
				pos_mode: "Restaurant",
				restaurant_roles: ["VunaPOS Kitchen User"],
			});
		const screen = await render(
			<StockRouteGuard kind="entry">
				<Text>Document</Text>
			</StockRouteGuard>
		);
		expect(screen.queryByText("Document")).toBeNull();
		expect(screen.getByText("Redirected")).toBeTruthy();
	}
);
