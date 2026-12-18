import {
	act,
	cleanup,
	fireEvent,
	render,
	waitFor,
} from "@testing-library/react-native";

const mockSetPreference = jest.fn();
const onSignOut = jest.fn().mockResolvedValue(undefined);
const mockCheckForUpdates = jest.fn().mockResolvedValue(undefined);
const mockReopenUpdateSheet = jest.fn();
let mockAvailableRelease: { versionName: string } | null = null;

jest.mock("@/features/appUpdates/AppUpdateProvider", () => ({
	useAppUpdate: () => ({
		availableRelease: mockAvailableRelease,
		checkForUpdates: mockCheckForUpdates,
		reopenUpdateSheet: mockReopenUpdateSheet,
		status: mockAvailableRelease ? "available" : "idle",
	}),
}));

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
		mockAvailableRelease = null;
	});

	afterEach(async () => {
		await cleanup();
	});

	it("checks for updates without leaving Profile", async () => {
		const screen = await render(<ProfileScreen onClose={onClose} />);
		await fireEvent.press(screen.getByLabelText("Check for app updates"));
		expect(mockCheckForUpdates).toHaveBeenCalledWith({ force: true });
		expect(mockReopenUpdateSheet).toHaveBeenCalledTimes(1);
		expect(onClose).not.toHaveBeenCalled();
		expect(screen.getByText("Profile")).toBeTruthy();
	});

	it("reopens an available update over Profile without checking again", async () => {
		mockAvailableRelease = { versionName: "1.2.0" };
		const screen = await render(<ProfileScreen onClose={onClose} />);
		await fireEvent.press(screen.getByLabelText("View app update"));
		expect(mockReopenUpdateSheet).toHaveBeenCalledTimes(1);
		expect(mockCheckForUpdates).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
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
		expect(screen.getByTestId("sign-out-modal")).toBeTruthy();
		expect(screen.getByTestId("sign-out-dialog").props.accessibilityViewIsModal).toBe(true);
		expect(onSignOut).not.toHaveBeenCalled();
		await fireEvent.press(screen.getByLabelText("Confirm signing out"));

		await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("dismisses the popup with Cancel, outside tap and Android Back without signing out", async () => {
		const screen = await render(<ProfileScreen onClose={onClose} onSignOut={onSignOut} />);
		for (const dismissal of ["Cancel signing out", "Dismiss sign out confirmation", "back"]) {
			await fireEvent.press(screen.getByLabelText("Sign out"));
			if (dismissal === "back") {
				await fireEvent(screen.getByTestId("sign-out-modal"), "requestClose");
			} else {
				await fireEvent.press(screen.getByLabelText(dismissal));
			}
			expect(screen.queryByTestId("sign-out-dialog")).toBeNull();
		}
		expect(onSignOut).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it("keeps the confirmation open and prevents repeated actions while signing out", async () => {
		let finish!: () => void;
		onSignOut.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
		const screen = await render(<ProfileScreen onClose={onClose} onSignOut={onSignOut} />);
		await fireEvent.press(screen.getByLabelText("Sign out"));
		await fireEvent.press(screen.getByLabelText("Confirm signing out"));
		await fireEvent.press(screen.getByLabelText("Confirm signing out"));
		await fireEvent.press(screen.getByLabelText("Cancel signing out"));
		await fireEvent.press(screen.getByLabelText("Dismiss sign out confirmation"));
		await fireEvent(screen.getByTestId("sign-out-modal"), "requestClose");
		expect(screen.getByTestId("sign-out-dialog")).toBeTruthy();
		expect(onSignOut).toHaveBeenCalledTimes(1);
		expect(onClose).not.toHaveBeenCalled();
		await act(async () => finish());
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
