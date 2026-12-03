import { useState } from "react";
import { Button, Text, TextInput } from "react-native-paper";
import { usePosCustomerLoyalty } from "@/features/pos/hooks/usePosCustomerLoyalty";
import { usePosCustomerShippingAddresses } from "@/features/pos/hooks/usePosCustomerShippingAddresses";
import { usePosWorkflowActions } from "@/features/pos/hooks/usePosWorkflowActions";
import { PosCheckoutFieldsCard } from "@/features/pos/components/PosCheckoutFieldsCard";
import { useRestaurant } from "../context/RestaurantContext";
import type { SessionBillDTO } from "../types";

export function VisitLoyalty({
	bill,
	apply,
	disabled,
}: {
	bill: SessionBillDTO;
	apply: (points: number) => void;
	disabled: boolean;
}) {
	const r = useRestaurant();
	const loyalty = usePosCustomerLoyalty(bill.session.customer, r.posProfile);
	const [value, setValue] = useState(String(bill.invoice.loyalty_points || ""));
	if (!loyalty.data?.enrolled) return null;
	const points = Number(value);
	return (
		<>
			<TextInput
				label={`Redeem loyalty points (${loyalty.data.points} available)`}
				keyboardType="number-pad"
				value={value}
				disabled={disabled}
				onChangeText={setValue}
			/>
			<Button
				disabled={
					disabled ||
					!Number.isSafeInteger(points) ||
					points < 0 ||
					points > loyalty.data.points ||
					points === (bill.invoice.loyalty_points || 0)
				}
				onPress={() => apply(points)}
			>
				Recalculate bill
			</Button>
		</>
	);
}
export function VisitFields({
	bill,
	fields,
	setFields,
	address,
	setAddress,
}: {
	bill: SessionBillDTO;
	fields: Record<string, string>;
	setFields: (f: Record<string, string>) => void;
	address: string;
	setAddress: (a: string) => void;
}) {
	const r = useRestaurant();
	const addresses = usePosCustomerShippingAddresses(
		bill.session.customer,
		r.posProfile,
	);
	const [pick, setPick] = useState(false);
	return (
		<>
			{!!addresses.error && <Text>{addresses.error}</Text>}
			{!!addresses.data?.length && (
				<Button onPress={() => setPick(!pick)}>
					{address || "Choose shipping address (optional)"}
				</Button>
			)}
			{pick && (
				<>
					<Button
						onPress={() => {
							setAddress("");
							setPick(false);
						}}
					>
						No shipping address
					</Button>
					{addresses.data?.map((a) => (
						<Button
							key={a.name}
							onPress={() => {
								setAddress(a.name);
								setPick(false);
							}}
						>
							{a.formatted_address || a.address_title || a.name}
						</Button>
					))}
				</>
			)}
			{(bill.invoice.doctype === "POS Invoice" ||
				bill.invoice.doctype === "Sales Invoice") && (
				<PosCheckoutFieldsCard
					fields={r.profile.checkout_fields}
					values={fields}
					transactionDoctype={bill.invoice.doctype}
					onChange={(name, value) => setFields({ ...fields, [name]: value })}
				/>
			)}
		</>
	);
}
export function VisitWorkflow({
	bill,
	changed,
}: {
	bill: SessionBillDTO;
	changed: () => void;
}) {
	const r = useRestaurant();
	const flow = usePosWorkflowActions({
		doctype: bill.invoice.doctype,
		name: bill.invoice.name,
		posProfile: r.posProfile,
	});
	return (
		<>
			<Text>
				{bill.invoice.docstatus === 2
					? "This invoice was cancelled. Ask accounts to reconcile any receipts."
					: "This invoice is saved, not submitted. Do not collect the payment again. The table stays assigned until submission."}
			</Text>
			{!!flow.error && <Text accessibilityRole="alert">{flow.error}</Text>}
			{bill.invoice.docstatus === 0 &&
				flow.actions.map((a) => (
					<Button
						key={a.action}
						disabled={!!flow.isApplying}
						onPress={async () => {
							if (await flow.apply(a.action)) changed();
						}}
					>
						{a.action} → {a.next_state}
					</Button>
				))}
			{!flow.isLoading && !flow.actions.length && (
				<Text>No approval action is available to you.</Text>
			)}
		</>
	);
}
