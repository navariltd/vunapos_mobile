import { CashMovementConfirmation } from "./CashMovementConfirmation";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable } from "react-native";
import { Button, Checkbox, Text, TextInput } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import storage from "expo-sqlite/kv-store";
import { useToast } from "@/components/feedback/ToastProvider";
import { newId } from "@/features/restaurant/logic/ids";
import {
	FrappeClientError,
	getFrappeMethod,
	postFrappeJsonMethod,
} from "@/services/frappeClient";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { formatPosCurrency } from "../currency";
import { currencyScale, totalToMinorUnits } from "../paymentAllocation";

type Drop = {
	name: string;
	cashier: string;
	pos_profile: string;
	amount: number;
	bag_reference?: string;
};
type Attempt = {
	command: {
		pos_profile: string;
		reference: string;
		drops: string[];
		request_id: string;
	};
	total: number;
	safe: string;
	bank: string;
	currency: string;
};
type Props = {
	site: string;
	sid: string;
	profile: string;
	cashier: string;
	safe: string;
	bank: string;
	currency: string;
	precision: number;
	disabled: boolean;
	onBanked?: () => void;
};
const api = "vunapos.api.cash_drops.";
function recover(key: string, profile: string): Attempt | null {
	const raw = storage.getItemSync(key);
	if (raw == null) return null;
	const a: Attempt = JSON.parse(raw);
	const c = a?.command;
	if (
		!c ||
		c.pos_profile !== profile ||
		!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(c.request_id) ||
		typeof c.reference !== "string" ||
		!c.reference.trim() ||
		!Array.isArray(c.drops) ||
		!c.drops.length ||
		c.drops.length > 200 ||
		!c.drops.every((n) => typeof n === "string" && !!n) ||
		new Set(c.drops).size !== c.drops.length ||
		!Number.isFinite(a.total) ||
		a.total <= 0 ||
		!a.safe ||
		!a.bank ||
		!a.currency
	)
		throw Error("Invalid deposit record");
	return a;
}
export function BankDeposit({
	site,
	sid,
	profile,
	cashier,
	safe,
	bank,
	currency,
	precision,
	disabled,
	onBanked,
}: Props) {
	const journal = JSON.stringify([
		"mobile-bank-deposit-v1",
		site,
		profile,
		cashier,
	]);
	const palette = useSellingPalette(),
		toast = useToast();
	const [initial] = useState(() => {
		try {
			return { attempt: recover(journal, profile), broken: false };
		} catch {
			return { attempt: null, broken: true };
		}
	});
	const [confirmation, setConfirmation] = useState<Attempt | null>(null);
	const [attempted, setAttempted] = useState(false);
	const referenceInput = useRef<{ focus: () => void } | null>(null);
	const [pending, savePending] = useState(initial.attempt);
	const [open, setOpen] = useState(false),
		[version, reload] = useState(0);
	const [rows, setRows] = useState<Drop[] | null>(null),
		[selected, select] = useState<string[]>([]);
	const [reference, setReference] = useState(""),
		[notice, report] = useState(""),
		[listError, setListError] = useState("");
	const [busy, setBusy] = useState(false),
		lock = useRef(false);
	const mismatch =
		pending &&
		(pending.safe !== safe ||
			pending.bank !== bank ||
			pending.currency !== currency);
	const money = (amount: number) =>
		formatPosCurrency(amount, currency, precision);
	const total =
		pending?.total ??
		(rows ?? []).reduce(
			(sum, r) =>
				sum +
				(selected.includes(r.name)
					? totalToMinorUnits(r.amount, precision)
					: 0),
			0,
		) / currencyScale(precision);
	useEffect(() => {
		if (!open || pending || disabled) return;
		const ac = new AbortController();
		void getFrappeMethod<Drop[]>(
			site,
			sid,
			api + "available_drops",
			{ pos_profile: profile },
			ac.signal,
		)
			.then((list) => {
				if (
					!Array.isArray(list) ||
					!list.every(
						(r) =>
							r?.name &&
							Number.isFinite(Number(r.amount)) &&
							Number(r.amount) > 0,
					)
				)
					throw Error("Invalid handover list. Refresh and try again.");
				if (!ac.signal.aborted) {
					setListError("");
					select((old) =>
						old.filter((name) => list.some((row) => row.name === name)),
					);
					setRows(list);
				}
			})
			.catch((e) => {
				if (!ac.signal.aborted) {
					setRows(null);
					select([]);
					setListError(
						e instanceof Error
							? e.message
							: "Could not load eligible handovers.",
					);
				}
			});
		return () => ac.abort();
	}, [open, pending, disabled, profile, site, sid, version]);
	function refreshList() {
		setRows(null);
		select([]);
		setListError("");
		reload((v) => v + 1);
	}
	function close() {
		if (!lock.current) {
			setAttempted(false);
			setOpen(false);
			select([]);
			setRows(null);
			setListError("");
			setReference("");
			report("");
		}
	}
	async function send(attempt: Attempt) {
		if (lock.current || disabled || mismatch) return;
		lock.current = true;
		setBusy(true);
		report("");
		try {
			storage.setItemSync(journal, JSON.stringify(attempt));
			savePending(attempt);
			let name: string;
			try {
				name = await postFrappeJsonMethod<string>(
					site,
					sid,
					api + "record_deposit",
					attempt.command,
				);
				if (typeof name !== "string" || !name.trim())
					throw Error("Missing Payment Entry");
			} catch (e) {
				if (
					!pending &&
					e instanceof FrappeClientError &&
					e.code === "api" &&
					[403, 417, 422].includes(e.status ?? 0)
				) {
					storage.removeItemSync(journal);
					savePending(null);
					refreshList();
					throw e;
				}
				throw Error(
					"Deposit not confirmed. Retry the original deposit or check the bank slip in Desk.",
				);
			}
			storage.removeItemSync(journal);
			savePending(null);
			setOpen(false);
			select([]);
			setReference("");
			setRows(null);
			toast.success("Bank deposit recorded: " + name);
			onBanked?.();
		} catch (e) {
			report(e instanceof Error ? e.message : "Could not record the deposit.");
		} finally {
			lock.current = false;
			setBusy(false);
		}
	}
	function review() {
		if (busy || disabled || mismatch || (!pending && !rows)) return;
		setAttempted(true);
		if (!pending && !reference.trim()) referenceInput.current?.focus();
		if (
			disabled ||
			mismatch ||
			(!pending && (!selected.length || !reference.trim() || !rows))
		)
			return;
		const attempt = pending ?? {
			command: {
				pos_profile: profile,
				reference: reference.trim(),
				drops: [...selected].sort(),
				request_id: newId(),
			},
			total,
			safe,
			bank,
			currency,
		};
		Keyboard.dismiss();
		setConfirmation(attempt);
	}
	return (
		<>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={
					pending ? "Review unconfirmed deposit" : "Bank deposit"
				}
				accessibilityState={{
					disabled: !!(disabled || initial.broken || !!mismatch),
				}}
				disabled={!!(disabled || initial.broken || !!mismatch)}
				onPress={() => { setAttempted(false); setOpen(true); }}
				style={{
					flex: 1,
					minHeight: 44,
					flexDirection: "row",
					alignItems: "center",
					justifyContent: "center",
					gap: 8,
					padding: 10,
					borderWidth: 1,
					borderColor: palette.navSelected,
					backgroundColor: palette.navSelected,
					borderRadius: 8,
					opacity: disabled || initial.broken || !!mismatch ? 0.5 : 1,
				}}
			>
				<MaterialCommunityIcons
					name="bank-outline"
					size={18}
					color={palette.primary}
				/>
				<Text
					style={{
						flexShrink: 1,
						textAlign: "center",
						fontSize: 14,
						fontWeight: "600",
						color: palette.primary,
					}}
				>
					{pending ? "Review unconfirmed deposit" : "Bank deposit"}
				</Text>
			</Pressable>
			{initial.broken || mismatch ? (
				<Text>
					Check the previous deposit in Desk before recording another.
				</Text>
			) : null}
			{open ? (
				<Sheet
					visible
					keyboardAware
					maxWidth={560}
					title="Bank deposit"
					onClose={close}
					footer={
						<>
							<Button
								disabled={busy}
								textColor={palette.onSurface}
								onPress={close}
							>
								Cancel
							</Button>
							{pending || rows?.length ? (
								<Button
									mode="contained"
									buttonColor={palette.primary}
									textColor={palette.onPrimary}
									contentStyle={{ minHeight: 48 }}
									style={{ borderRadius: 8, flex: 1 }}
									loading={busy}
									disabled={
										busy ||
										disabled ||
										!!mismatch ||
										(!pending && !rows?.length)
									}
									onPress={review}
								>
									{pending ? "Retry same deposit" : "Continue"}
								</Button>
							) : null}
						</>
					}
				>
					{pending ? (
						<>
							<Text variant="titleMedium">Original handovers</Text>
							<Text>{pending.command.drops.join(", ")}</Text>
						</>
					) : listError ? (
						<>
							<Text accessibilityRole="alert" style={{ color: palette.error }}>
								{listError}
							</Text>
							<Button disabled={disabled} onPress={refreshList}>
								Refresh handovers
							</Button>
						</>
					) : !rows ? (
						<Text>
							{disabled ? "Reconnect to load handovers." : "Loading handovers…"}
						</Text>
					) : !rows.length ? (
						<Text>No handovers are waiting to be banked from this safe.</Text>
					) : (
						<>
							<Text variant="titleMedium">Select handovers</Text>
							{attempted && !selected.length && <Text accessibilityRole="alert" style={{ color: palette.error }}>Select at least one handover.</Text>}
							{rows.map((r) => (
								<Checkbox.Item
									key={r.name}
									position="leading"
									color={palette.primary}
									labelStyle={{ fontSize: 13, textAlign: "left" }}
									style={{
										borderBottomWidth: 1,
										borderBottomColor: palette.border,
										backgroundColor: selected.includes(r.name)
											? palette.navSelected
											: palette.surface,
									}}
									label={
										r.name +
										" · " +
										money(Number(r.amount)) +
										"\n" +
										[r.cashier, r.pos_profile, r.bag_reference]
											.filter(Boolean)
											.join(" · ")
									}
									status={selected.includes(r.name) ? "checked" : "unchecked"}
									disabled={disabled || busy}
									onPress={() =>
										select((old) =>
											old.includes(r.name)
												? old.filter((n) => n !== r.name)
												: [...old, r.name],
										)
									}
								/>
							))}
						</>
					)}
					{pending || rows?.length ? (
						<>
							<TextInput
								ref={(input: { focus: () => void } | null) => { referenceInput.current = input; }}
								error={attempted && !pending && !reference.trim()}
								accessibilityHint={attempted && !pending && !reference.trim() ? "Enter the bank slip reference." : undefined}
								mode="outlined"
								dense
								activeOutlineColor={palette.primary}
								outlineColor={palette.border}
								style={{ backgroundColor: palette.surface }}
								label="Bank slip reference *"
								accessibilityLabel="Bank slip reference, required"
								value={pending?.command.reference ?? reference}
								maxLength={140}
								disabled={!!pending || busy}
								onChangeText={setReference}
							/>
							{attempted && !pending && !reference.trim() && <Text accessibilityRole="alert" style={{ color: palette.error }}>Enter the bank slip reference.</Text>}
							<Text
								variant="titleMedium"
								style={{ fontVariant: ["tabular-nums"], paddingVertical: 12 }}
							>
								{pending?.command.drops.length ?? selected.length} selected ·{" "}
								{money(total)}
							</Text>
						</>
					) : null}
					{notice ? (
						<Text accessibilityRole="alert" style={{ color: palette.error }}>
							{notice}
						</Text>
					) : null}

					{confirmation && (
						<CashMovementConfirmation
							title={pending ? "Retry bank deposit?" : "Confirm bank deposit"}
							amount={money(confirmation.total)}
							details={
								confirmation.command.drops.length +
								" handover(s)\n" +
								confirmation.safe +
								" → " +
								confirmation.bank +
								"\nBank slip: " +
								confirmation.command.reference
							}
							retry={!!pending}
							onCancel={() => setConfirmation(null)}
							onConfirm={() => {
								setConfirmation(null);
								void send(confirmation);
							}}
						/>
					)}
				</Sheet>
			) : null}
		</>
	);
}
