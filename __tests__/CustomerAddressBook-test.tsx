import { fireEvent, render } from "@testing-library/react-native";
import {
	CustomerAddressBook,
	updateAddressValue,
} from "@/features/pos/components/CustomerAddressBook";
import { postVunaJsonMethod } from "@/services/frappeClient";
import type { AddressForm, PosCustomerDetails } from "@/features/pos/types";

jest.mock("@/features/auth/AppSessionProvider", () => ({
	useAppSession: () => ({ companyUrl: "site", sessionId: "sid" }),
}));
jest.mock("@/services/frappeClient", () => ({ postVunaJsonMethod: jest.fn() }));
jest.mock("@/theme/AppearanceProvider", () => ({
	useAppearance: () => ({ palette: {} }),
}));
jest.mock("react-native-paper", () => {
	const { Text, TextInput, Pressable } = require("react-native");
	return {
		Text,
		TextInput,
		Button: ({ children, ...props }: any) => (
			<Pressable {...props}>
				<Text>{children}</Text>
			</Pressable>
		),
	};
});
const form: AddressForm = {
	fields: [{ name: "city", label: "City", type: "Data", required: true }],
	values: { city: "Nairobi" },
};
const details: PosCustomerDetails = {
	customer: { customer: "ABC", customer_name: "ABC" },
	loyalty: null,
	balance: 0,
	as_of: "now",
	addresses: [
		{
			name: "ABC-Billing",
			modified: "original",
			formatted_address: "Nairobi",
			can_edit: true,
			form,
		},
	],
	can_add_address: false,
};
const save = jest.mocked(postVunaJsonMethod);
beforeEach(() => save.mockReset());
it("shows missing required fields inline and clears them after correction without saving invalid data", async () => {
 const screen = await render(<CustomerAddressBook details={details} profile="Ruiru" online refresh={jest.fn()} />);
 await fireEvent.press(screen.getByLabelText("Edit ABC-Billing"));
 await fireEvent.changeText(screen.getByDisplayValue("Nairobi"), "   ");
 await fireEvent.press(screen.getByText("Save address"));
 expect(save).not.toHaveBeenCalled();
 expect(screen.getByText("Enter City before saving.")).toBeTruthy();
 await fireEvent.changeText(screen.getByDisplayValue("   "), "Ruiru");
 expect(screen.queryByText("Enter City before saving.")).toBeNull();
 await fireEvent.press(screen.getByText("Save address"));
 expect(save).toHaveBeenCalledTimes(1);
});
it("keeps an edit on conflict or disconnection and only submits changes with the original version", async () => {
	const refresh = jest.fn();
	const props = { details, profile: "Ruiru", online: true, refresh };
	const screen = await render(<CustomerAddressBook {...props} />);
	expect(screen.queryByText("Add address")).toBeNull();
	await fireEvent.press(screen.getByLabelText("Edit ABC-Billing"));
	await fireEvent.changeText(screen.getByDisplayValue("Nairobi"), "Ruiru");
	await screen.rerender(<CustomerAddressBook {...props} online={false} />);
	expect(screen.getByText("Reconnect to save this address.")).toBeTruthy();
	await fireEvent.press(screen.getByText("Save address"));
	expect(save).not.toHaveBeenCalled();
	await screen.rerender(<CustomerAddressBook {...props} />);
	save.mockRejectedValueOnce(
		new Error("Address changed. Refresh and try again.")
	);
	await fireEvent.press(screen.getByText("Save address"));
	expect(
		screen.getByText("Address changed. Refresh and try again.")
	).toBeTruthy();
	expect(screen.getByDisplayValue("Ruiru")).toBeTruthy();
	expect(refresh).not.toHaveBeenCalled();
	expect(save).toHaveBeenCalledWith(
		"site",
		"sid",
		"vunapos.api.customer.save_customer_address",
		{
			customer: "ABC",
			pos_profile: "Ruiru",
			name: "ABC-Billing",
			modified: "original",
			values: { city: "Ruiru" },
		}
	);
});
it("permits adding independently of editing and refreshes after a successful create", async () => {
	const refresh = jest.fn();
	const screen = await render(
		<CustomerAddressBook
			profile="Ruiru"
			online
			refresh={refresh}
			details={{
				...details,
				can_add_address: true,
				new_address_form: form,
				addresses: [{ ...details.addresses![0], can_edit: false }],
			}}
		/>
	);
	expect(screen.queryByLabelText("Edit ABC-Billing")).toBeNull();
	await fireEvent.press(screen.getByText("Add address"));
	await fireEvent.press(screen.getByText("Save address"));
	expect(save).toHaveBeenCalledWith(
		"site",
		"sid",
		"vunapos.api.customer.save_customer_address",
		{ customer: "ABC", pos_profile: "Ruiru", values: { city: "Nairobi" } }
	);
	expect(refresh).toHaveBeenCalledTimes(1);
});
it("only clears editable dependent locations when the selected parent changes", () => {
	const f = {
		fields: ["country", "vuna_county", "vuna_town"].map((name) => ({
			name,
			label: name,
			type: "Link",
			readonly: name === "vuna_town",
		})),
		values: { country: "Kenya", vuna_county: "Kiambu", vuna_town: "Ruiru" },
	};
	expect(updateAddressValue(f, f.values, "country", "Kenya")).toBe(f.values);
	expect(updateAddressValue(f, f.values, "country", "Uganda")).toEqual({
		country: "Uganda",
		vuna_county: "",
		vuna_town: "Ruiru",
	});
});
