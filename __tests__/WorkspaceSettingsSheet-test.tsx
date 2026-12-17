import {
	cleanup,
	fireEvent,
	render,
	waitFor,
} from "@testing-library/react-native";

const mockSetPreference = jest.fn();
const onSignOut = jest.fn().mockResolvedValue(undefined);

jest.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ bottom: 24, left: 0, right: 0, top: 0 }),
}));

jest.mock("@/theme/AppearanceProvider", () => ({
	useAppearance: () => ({
		palette: {
			background: "#f8f8f8",
			border: "#c7c7c7",
			borderSubtle: "#ededed",
			disabled: "#a3a3a3",
			error: "#cc2929",
			errorSurface: "#fff0f0",
			onError: "#941f1f",
			onPrimary: "#ffffff",
			onSurface: "#171717",
			onSurfaceMuted: "#525252",
			primary: "#16794c",
			scrim: "rgba(23, 23, 23, 0.48)",
			success: "#16794c",
			surface: "#ffffff",
			surfaceContainer: "#f3f3f3",
			surfaceContainerHigh: "#e9e9e9",
		},
		preference: "system",
		setPreference: mockSetPreference,
	}),
}));

import { ProfileScreen } from "@/features/shell/components/ProfileScreen";

describe("ProfileScreen", () => {
	const onClose = jest.fn();

	beforeEach(() => {
		jest.clearAllMocks();
	});

	afterEach(async () => {
		await cleanup();
	});

	it("shows appearance without sale mode or device settings", async () => {
		const screen = await render(<ProfileScreen onClose={onClose} />);

		expect(screen.getByText("Profile")).toBeTruthy();
		expect(screen.queryByText("Sale mode")).toBeNull();
		expect(screen.queryByText("Device settings")).toBeNull();
		expect(screen.getByLabelText("Back")).toBeTruthy();
		expect(
			screen.getByRole("radio", { name: "Auto" }).props.accessibilityState,
		).toEqual({ selected: true });
	});

	it("changes appearance and returns using Back", async () => {
		const screen = await render(<ProfileScreen onClose={onClose} />);

		await fireEvent.press(screen.getByLabelText("Back"));
		await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));

		expect(onClose).toHaveBeenCalledTimes(1);
		expect(mockSetPreference).toHaveBeenCalledWith("dark");
	});

	it("adds restaurant context to the shared settings without a second profile layout", async () => {
		const screen = await render(<ProfileScreen onClose={onClose} onSignOut={onSignOut}
			contextLabel="Kitchen User" contextFields={[
				{ label: "Restaurant", value: "QA Restaurant" },
				{ label: "Branch", value: "A long branch name that should wrap" },
				{ label: "Shift", value: "Not required" },
			]} />);
		await fireEvent.press(screen.getByLabelText("POS configuration"));
		expect(screen.getByText("QA Restaurant")).toBeTruthy();
		expect(screen.getByText("Not required")).toBeTruthy();
		expect(screen.getByText("A long branch name that should wrap")).toBeTruthy();
		await fireEvent.press(screen.getByLabelText("Sign out"));
		expect(onSignOut).not.toHaveBeenCalled();
	});

	it("requires confirmation before signing out", async () => {
		const screen = await render(
			<ProfileScreen
				onClose={onClose}

				onSignOut={onSignOut}
			/>,
		);

		await fireEvent.press(screen.getByLabelText("Sign out"));
		expect(onSignOut).not.toHaveBeenCalled();
		await fireEvent.press(screen.getByLabelText("Confirm signing out"));

		await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("retains long configuration values and the display name without editable fields", async () => {
		const screen = await render(
			<ProfileScreen
				onClose={onClose}
				bootstrap={{
					payment_modes: [],
					pos_session: {
						ready: true,
						has_opening_entry: true,
						cashier_full_name: "QA Cashier",
					},
					pos_profile: {
						name: "Retail",
						warehouse: "A long warehouse name across multiple lines",
						company: "Company",
						currency: "KES",
						default_customer: "Walk-in",
					},
				}}
			/>,
		);
		expect(screen.getByText("QA Cashier")).toBeTruthy();
expect(screen.queryByText("A long warehouse name across multiple lines")).toBeNull();
await fireEvent.press(screen.getByLabelText("POS configuration"));
		expect(
			screen.getByText("A long warehouse name across multiple lines"),
		).toBeTruthy();
		expect(screen.getByText("Walk-in")).toBeTruthy();
expect(screen.queryByText("Company")).toBeNull();
expect(screen.getAllByText("Default customer")).toHaveLength(1);
expect(screen.getByText("Workplace")).toBeTruthy();
expect(screen.getByText("Selling defaults")).toBeTruthy();
expect(screen.queryByText("POS Profile")).toBeNull();
		expect(screen.getByText("POS configuration")).toBeTruthy();
		expect(screen.queryByLabelText("Company")).toBeNull();
		await fireEvent.press(screen.getByRole("radio", { name: "Auto" }));
		expect(mockSetPreference).toHaveBeenCalledWith("system");
	});
});
