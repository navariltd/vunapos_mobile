import { useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { Button, HelperText, Text, TextInput } from "react-native-paper";
import storage from "expo-sqlite/kv-store";
import {
	restaurantRead,
	restaurantWrite,
	RestaurantApiError,
} from "../api/restaurantClient";
import type { PosC2BGatewayPayment } from "@/features/pos/types";
import { useRestaurant } from "../context/RestaurantContext";
import { newId } from "../logic/ids";
import { visitReceipts } from "../logic/visitReceipts";
import type { SessionBillDTO } from "../types";
import { spacing } from "@/theme/tokens";
import { GatewayDialogFrame } from "@/features/pos/components/GatewayDialogFrame";
import { ChipRow } from "./ChipRow";

export function VisitGateway({
	bill,
	refresh,
	onBusy,
	onUncertain,
	stale = false,
}: {
	bill: SessionBillDTO;
	refresh: () => Promise<void>;
	onBusy: (busy: boolean) => void;
	onUncertain: (uncertain: boolean) => void;
	stale?: boolean;
}) {
	const r = useRestaurant();
	const storageKey = JSON.stringify([
		"visit-gateway-v1",
		r.connection.companyUrl,
		r.posProfile,
		r.shift?.cashier,
		bill.session.name,
	]);
	const modes = r.paymentModes.filter((m) => m.payment_gateway);
	const links = bill.gateway_links ?? [];
	const recovered = visitReceipts(bill, r.paymentModes, r.currencyPrecision);
	const [mode, setMode] = useState("");
	const [method, setMethod] = useState<"prompt" | "receipt">("prompt");
	const [value, setValue] = useState("");
	const [amount, setAmount] = useState("");
	const [attempted, setAttempted] = useState(false);
	const amountInput = useRef<{ focus: () => void } | null>(null);
	const valueInput = useRef<{ focus: () => void } | null>(null);
	const amountInvalid = !Number.isFinite(Number(amount.trim())) || Number(amount.trim()) <= 0 || Number(amount.trim()) > recovered.remaining;
	const [reason, setReason] = useState("");
	const [handoverAttempted, setHandoverAttempted] = useState<string | null>(null);
	const reasonRefs = useRef<Record<string, { focus: () => void } | null>>({});
	const [error, setError] = useState("");
	const [matches, setMatches] = useState<PosC2BGatewayPayment[]>([]);
	const [busy, setBusy] = useState(false);
	const [open, setOpen] = useState(false);
	const lock = useRef(false);
	const [saved, setSaved] = useState(() => {
		try {
			return { attempt: storage.getItemSync(storageKey), broken: false };
		} catch {
			return { attempt: null, broken: true };
		}
	});
	async function run(job: () => Promise<void>) {
		if (lock.current) return;
		lock.current = true;
		setBusy(true);
		onBusy(true);
		setError("");
		try {
			await job();
		} catch (e) {
			setError(
				e instanceof Error ? e.message : "Could not confirm the payment.",
			);
		} finally {
			await refresh();
			lock.current = false;
			setBusy(false);
			onBusy(false);
		}
	}
	async function send() {
		const n = Number(amount.trim());
		if (saved.attempt) {
			const result = await restaurantWrite<{
				link: string | null;
				status?: string;
			}>(r.connection, "lookup_session_payment", {
				session: bill.session.name,
				pos_profile: r.posProfile,
				request_key: saved.attempt,
			});
			storage.removeItemSync(storageKey);
			setSaved({ attempt: null, broken: false });
			setMode("");
			setError(
				result.link
					? `Original attempt: ${result.status}. No new prompt was sent.`
					: "No saved attempt was found. Check the refreshed receipts and confirm with the customer before starting another payment.",
			);
			return;
		}
		if (
			!Number.isFinite(n) ||
			n <= 0 ||
			n > recovered.remaining ||
			!value.trim() ||
			recovered.error ||
			!mode
		)
			throw new Error(
				"Check the amount and enter the phone number or receipt reference.",
			);
		const attempt = {
			method:
				method === "prompt"
					? "initiate_stk_gateway_payment"
					: "attach_c2b_gateway_payment",
			params: {
				restaurant_session: bill.session.name,
				bill_fingerprint: bill.fingerprint,
				pos_profile: r.posProfile,
				customer: bill.session.customer,
				currency: bill.session.currency || r.currency,
				amount: n,
				mode_of_payment: mode,
				loyalty_points: bill.invoice.loyalty_points || undefined,
				idempotency_key: newId(),
				...(method === "prompt"
					? {
							phone_number: value.trim(),
							account_reference: bill.account_reference,
						}
					: { transaction_reference: value.trim() }),
			},
		};
		storage.setItemSync(storageKey, attempt.params.idempotency_key);
		setSaved({ attempt: attempt.params.idempotency_key, broken: false });
		try {
			await restaurantWrite(
				r.connection,
				"vunapos.api.gateway." + attempt.method,
				attempt.params,
			);
		} catch (e) {
			if (
				e instanceof RestaurantApiError &&
				e.code &&
				!e.cause &&
				!e.isConnection &&
				e.code !== "IDEMPOTENCY_CONFLICT"
			) {
				storage.removeItemSync(storageKey);
				setSaved({ attempt: null, broken: false });
			}
			throw e;
		}
		storage.removeItemSync(storageKey);
		setSaved({ attempt: null, broken: false });
		setMode("");
		setValue("");
	}
	useEffect(() => {
		onUncertain(saved.broken || !!saved.attempt);
	}, [saved, onUncertain]);
	if (!modes.length && !links.length && !saved.attempt && !saved.broken)
		return null;
	const disabled = busy || stale || !r.canTakePayment || !r.shiftReady;
	const locked = busy || saved.broken || !!saved.attempt || links.some(link => !["Paid", "Authorized"].includes(link.status));
	const content = (
		<View style={{ gap: spacing.xs }}>
			{links.map((link) => (
				<View key={link.name}>
					<Text>
						{link.mode_of_payment} · {link.amount} · {link.status} ·{" "}
						{link.transaction_reference || link.name}
					</Text>
					{!link.handover_required &&
						!["Paid", "Authorized"].includes(link.status) && (
							<Button
								disabled={disabled}
								onPress={() =>
									void run(async () => {
										await restaurantWrite(
											r.connection,
											"vunapos.api.gateway.get_gateway_payment_status",
											{ gateway_payment_link: link.name },
										);
									})
								}
							>
								Check status
							</Button>
						)}
					{!link.handover_required &&
						!["Paid", "Authorized"].includes(link.status) && (
							<Button
								disabled={disabled}
								onPress={() =>
									Alert.alert(
										"Cancel payment request?",
										"This does not refund a payment. An already dispatched prompt may have to finish first.",
										[
											{ text: "Back", style: "cancel" },
											{
												text: "Cancel request",
												style: "destructive",
												onPress: () =>
													void run(async () => {
														await restaurantWrite(
															r.connection,
															"vunapos.api.gateway.cancel_gateway_payment_link",
															{ gateway_payment_link: link.name },
														);
													}),
											},
										],
									)
								}
							>
								Cancel request
							</Button>
						)}
					{link.handover_required && link.can_handover && (
						<>
							<TextInput
								label="Handover reason"
								accessibilityLabel={`Handover reason for ${link.name}`}
								ref={(input: { focus: () => void } | null) => { reasonRefs.current[link.name] = input; }}
								disabled={disabled}
								error={handoverAttempted === link.name && !reason.trim()}
								accessibilityHint={handoverAttempted === link.name && !reason.trim() ? "Enter a reason for the handover." : undefined}
								value={reason}
								onChangeText={setReason}
								maxLength={500}
							/>
							{handoverAttempted === link.name && !reason.trim() ? <HelperText type="error">Enter a reason for the handover.</HelperText> : null}
							<Button
								disabled={disabled}
								onPress={() => {
									if (disabled || lock.current) return;
									setHandoverAttempted(link.name);
									if (!reason.trim()) { reasonRefs.current[link.name]?.focus(); return; }
									void run(async () => {
										await restaurantWrite(
											r.connection,
											"handover_session_payment",
											{
												link: link.name,
												session: bill.session.name,
												pos_profile: r.posProfile,
												reason: reason.trim(),
											},
										);
										setReason("");
										setHandoverAttempted(null);
									})
								}}
							>
								Take over this receipt
							</Button>
						</>
					)}
				</View>
			))}
			{!!recovered.error && (
				<Text accessibilityRole="alert">{recovered.error}</Text>
			)}
			{saved.broken ? (
				<Text>
					Payment recovery is unavailable. Review this visit with a manager.
				</Text>
			) : saved.attempt ? (
				<Button disabled={disabled} onPress={() => void run(send)}>
					Recover original payment request
				</Button>
			) : (
				!recovered.error &&
				recovered.remaining > 0 &&
				bill.can_checkout !== false && (
					<>
						{modes
							.filter(
								(m) =>
									!links.some((l) => l.mode_of_payment === m.mode_of_payment),
							)
							.map((m) => (
								<Button
									key={m.mode_of_payment}
									disabled={disabled}
									onPress={() => {
										setMode(m.mode_of_payment);
										setAmount(String(recovered.remaining));
										setValue("");
										setMatches([]);
									}}
								>
									{m.mode_of_payment}
								</Button>
							))}
						{!!mode && !links.some((l) => l.mode_of_payment === mode) && (
							<>
								<ChipRow accessibilityLabel="Payment method" activeKey={method}
									chips={[{ key: "prompt", label: "STK Push", disabled }, { key: "receipt", label: "C2B Payment", disabled }]}
									onChange={key => { if (disabled) return; setMethod(key as "prompt" | "receipt"); setValue(""); setMatches([]); }} />
								<TextInput
									label={`Amount (${bill.session.currency || r.currency})`}
									ref={(input: { focus: () => void } | null) => { amountInput.current = input; }}
									error={attempted && amountInvalid}
									accessibilityHint={attempted && amountInvalid ? "Enter an amount above zero within the remaining balance." : undefined}
									mode="outlined"
									disabled={disabled}
									keyboardType="decimal-pad"
									value={amount}
									onChangeText={setAmount}
								/>
								{attempted && amountInvalid ? <HelperText type="error">Enter an amount above zero within the remaining balance.</HelperText> : null}
								<TextInput
									ref={(input: { focus: () => void } | null) => { valueInput.current = input; }}
									error={attempted && !value.trim()}
									accessibilityHint={attempted && !value.trim() ? "Enter the phone number or transaction reference." : undefined}
									mode="outlined"
									disabled={disabled}
									keyboardType={method === "prompt" ? "phone-pad" : "default"}
									label={
										method === "prompt" ? "Customer phone number" : "Transaction reference"
									}
									value={value}
									onChangeText={setValue}
								/>
								{attempted && !value.trim() ? <HelperText type="error">Enter the phone number or transaction reference.</HelperText> : null}
								{method === "receipt" && (
									<>
										<Button
											disabled={disabled}
											onPress={() =>
												void run(async () => {
													const found = await restaurantRead<
														PosC2BGatewayPayment[]
													>(
														r.connection,
														"vunapos.api.gateway.search_c2b_gateway_payments",
														{
															pos_profile: r.posProfile,
															mode_of_payment: mode,
															customer: bill.session.customer,
															currency: bill.session.currency,
															query: value.trim(),
															limit: 20,
														},
													);
													setMatches(found);
													if (!found.length) setError("No matching receipts.");
												})
											}
										>
											Find receipt
										</Button>
										{matches.map((row) => (
											<Button
												key={row.name}
												disabled={disabled}
												onPress={() => {
													setAmount(String(row.amount));
													setValue(row.transaction_id);
													setMatches([]);
												}}
											>
												{row.transaction_id} · {row.currency} {row.amount}
											</Button>
										))}
									</>
								)}
								<Button
									mode="contained"
									disabled={disabled}
									loading={busy}
									onPress={() => {
										if (disabled || lock.current) return;
										setAttempted(true);
										if (amountInvalid) { amountInput.current?.focus(); return; }
										if (!value.trim()) { valueInput.current?.focus(); return; }
										void run(send);
									}}
								>
									{method === "prompt"
										? "Send payment request"
										: "Confirm payment"}
								</Button>
							</>
						)}
					</>
				)
			)}
			{!!error && <Text accessibilityRole="alert">{error}</Text>}
		</View>
	);
	return <>
		<Button mode="outlined" onPress={() => setOpen(true)}>Gateway payment</Button>
		<GatewayDialogFrame visible={open || !!saved.attempt || saved.broken} channel={mode || modes.map(m => m.mode_of_payment).join(" · ")}
			locked={locked} onClose={() => setOpen(false)}>{content}</GatewayDialogFrame>
	</>;
}
