import { useRef, useState } from "react";
import { Modal, ScrollView, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Text, TextInput } from "react-native-paper";
import * as Location from "expo-location";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { postVunaJsonMethod } from "@/services/frappeClient";
import { useAppearance } from "@/theme/AppearanceProvider";
import type { AddressBookRow, AddressForm, PosCustomerDetails } from "../types";
import { PosCheckoutLinkComboBox } from "./PosCheckoutFieldsCard";

type Values = Record<string, string>;
type Draft = { form: AddressForm; row?: AddressBookRow };
const locations = [
	"country",
	"vuna_territory",
	"vuna_county",
	"vuna_constituency",
	"vuna_town",
];
export function updateAddressValue(
	form: AddressForm,
	values: Values,
	key: string,
	value: string
) {
	if ((values[key] || "") === value) return values;
	const next = { ...values, [key]: value };
	const index = locations.indexOf(key);
	if (index >= 0)
		for (const child of locations.slice(index + 1)) {
			if (form.fields.some((f) => f.name === child && !f.readonly))
				next[child] = "";
		}
	return next;
}
function filters(key: string, v: Values) {
	if (key === "vuna_territory") return { is_group: 0 };
	if (key === "vuna_county")
		return {
			disabled: 0,
			...(v.vuna_territory && { territory: v.vuna_territory }),
		};
	if (key === "vuna_constituency")
		return { disabled: 0, ...(v.vuna_county && { county: v.vuna_county }) };
	if (key === "vuna_town")
		return {
			disabled: 0,
			...(v.vuna_constituency
				? { constituency: v.vuna_constituency }
				: v.vuna_county && { county: v.vuna_county }),
		};
	return {};
}
export function CustomerAddressBook({
	details,
	profile,
	online,
	refresh,
}: {
	details: PosCustomerDetails;
	profile: string;
	online: boolean;
	refresh: () => void;
}) {
	const [draft, edit] = useState<Draft | null>(null);
	const { palette } = useAppearance();
	return (
		<View style={{ gap: 8 }}>
			<View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
				<Text style={{ color: palette.onSurface, fontSize: 16, fontWeight: "600" }}>Addresses</Text>
				{online && details.can_add_address && details.new_address_form && (
					<Button mode="outlined" icon="plus" textColor={palette.onSurface} contentStyle={{ minHeight: 44 }} style={{ borderColor: palette.border, borderRadius: 8 }} onPress={() => edit({ form: details.new_address_form! })}>
						Add address
					</Button>
				)}
			</View>
			{details.addresses?.map((row) => (
				<View key={row.name} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
					<View style={{ flex: 1 }}>
					<Text style={{ color: palette.onSurface }}>
						{row.address_type || row.address_title || row.name}
						{row.is_default ? " · Primary" : ""}
					</Text>
					<Text style={{ color: palette.onSurfaceMuted }}>
						{row.formatted_address}
					</Text>
					</View>
					{online && row.can_edit && row.form && (
						<Button
							mode="contained-tonal"
							icon="pencil-outline"
							textColor={palette.navActive}
							buttonColor={palette.navSelected}
							contentStyle={{ minHeight: 44 }}
              style={{ borderRadius: 8 }}
              accessibilityLabel={`Edit ${row.name}`}
							onPress={() => edit({ form: row.form!, row })}
						>
							Edit
						</Button>
					)}
				</View>
			))}
			{!details.addresses?.length && (
				<Text style={{ color: palette.onSurfaceMuted }}>
					No addresses available.
				</Text>
			)}
			{draft && (
				<AddressEditor
					draft={draft}
					customer={details.customer.customer}
					profile={profile}
					online={online}
					close={() => edit(null)}
					saved={() => {
						edit(null);
						refresh();
					}}
				/>
			)}
		</View>
	);
}
function AddressEditor({
	draft: { row, form },
	customer,
	profile,
	online,
	close,
	saved,
}: {
	draft: Draft;
	customer: string;
	profile: string;
	online: boolean;
	close: () => void;
	saved: () => void;
}) {
	const { companyUrl, sessionId } = useAppSession();
	const { palette } = useAppearance();
	const [values, set] = useState(form.values);
	const [error, fail] = useState("");
	const [busy, setBusy] = useState(false);
	const [locating, setLocating] = useState(false);
	const sending = useRef(false);
	function change(key: string, value: string) {
		set((v) => updateAddressValue(form, v, key, value));
	}
	async function locate() {
		setLocating(true);
		fail("");
		try {
			if (!(await Location.requestForegroundPermissionsAsync()).granted)
				throw new Error(
					"Location permission was not granted. Enter coordinates manually."
				);
			const { coords } = await Location.getCurrentPositionAsync({});
			set((v) => ({
				...v,
				vuna_latitude: String(coords.latitude),
				vuna_longitude: String(coords.longitude),
			}));
		} catch (e) {
			fail(
				e instanceof Error
					? e.message
					: "Location unavailable. Enter coordinates manually."
			);
		} finally {
			setLocating(false);
		}
	}
	async function save() {
		if (!companyUrl || !sessionId || !online || sending.current || locating)
			return;
		const fields = form.fields.filter(
			(f) => !f.readonly && !f.type.endsWith(" Break")
		);
		const missing = fields.find((f) => f.required && !values[f.name]?.trim());
		if (missing) {
			fail(`Enter ${missing.label} before saving.`);
			return;
		}
		const changes = Object.fromEntries(
			fields
				.filter(
					(f) =>
						f.name in values &&
						(row
							? values[f.name] !== form.values[f.name]
							: values[f.name] !== "")
				)
				.map((f) => [f.name, values[f.name]])
		);
		sending.current = true;
		setBusy(true);
		fail("");
		try {
			await postVunaJsonMethod(
				companyUrl,
				sessionId,
				"vunapos.api.customer.save_customer_address",
				{
					customer,
					pos_profile: profile,
					values: changes,
					...(row && { name: row.name, modified: row.modified }),
				}
			);
			saved();
		} catch (e) {
			fail(e instanceof Error ? e.message : "Could not save this address.");
		} finally {
			sending.current = false;
			setBusy(false);
		}
	}
	return (
		<Modal
			animationType="slide"
			onRequestClose={() => !sending.current && close()}
		>
			<SafeAreaView
				style={{ flex: 1, backgroundColor: palette.background, padding: 16 }}
			>
				<Text variant="titleLarge" style={{ color: palette.onSurface }}>
					{row ? "Edit address" : "Add address"}
				</Text>
				<ScrollView
					keyboardShouldPersistTaps="handled"
					contentContainerStyle={{ paddingVertical: 12, gap: 12 }}
				>
					{form.fields.map((f) => {
						if (f.type.endsWith(" Break"))
							return f.type !== "Column Break" && f.label ? (
								<Text
									key={f.name}
									variant="titleMedium"
									style={{ color: palette.onSurface }}
								>
									{f.label}
								</Text>
							) : null;
						if (f.type === "Device location")
							return (
								<Button
									key={f.name}
									disabled={busy || locating}
									onPress={locate}
								>
									{locating ? "Getting location…" : f.label}
								</Button>
							);
						const disabled = busy || f.readonly;
						const label =
							f.label +
							(f.required ? " *" : "") +
							(f.type === "Duration" ? " (seconds)" : "");
						const value = values[f.name] || "";
						if (f.type === "Check" || f.type === "Select" || f.type === "Link")
							return (
								<View key={f.name}>
									<Text style={{ color: palette.onSurface }}>{label}</Text>
									{f.type === "Check" ? (
										<Switch
											accessibilityLabel={f.label}
											disabled={disabled}
											value={["1", "true"].includes(value.toLowerCase())}
											onValueChange={(v) => change(f.name, v ? "1" : "0")}
										/>
									) : (
										<PosCheckoutLinkComboBox
											field={{
												doctype: "Address",
												fieldname: f.name,
												fieldtype: f.type,
												label: f.label,
												options: f.options,
												required: f.required,
											}}
											disabled={disabled}
											filters={JSON.stringify(filters(f.name, values))}
											value={value}
											onChange={change}
										/>
									)}
								</View>
							);
						return (
							<TextInput
								key={f.name}
								mode="outlined"
								label={label}
								value={value}
								disabled={disabled}
								multiline={["Small Text", "Text"].includes(f.type)}
								keyboardType={
									["Int", "Float", "Duration"].includes(f.type)
										? "numbers-and-punctuation"
										: f.options === "Email"
										? "email-address"
										: f.options === "Phone"
										? "phone-pad"
										: "default"
								}
								onChangeText={(v) => change(f.name, v)}
							/>
						);
					})}
				</ScrollView>
				{(!online || error) && (
					<Text
						accessibilityLiveRegion="polite"
						style={{ color: palette.error }}
					>
						{online ? error : "Reconnect to save this address."}
					</Text>
				)}
				<View
					style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}
				>
					<Button disabled={busy} onPress={close}>
						Cancel
					</Button>
					<Button
						mode="contained"
						disabled={!online || busy || locating}
						loading={busy}
						onPress={save}
					>
						Save address
					</Button>
				</View>
			</SafeAreaView>
		</Modal>
	);
}
