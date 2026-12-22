import { CashMovementConfirmation } from "./CashMovementConfirmation";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { Keyboard, Pressable, View } from "react-native";
import { Button, Text, TextInput } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import storage from "expo-sqlite/kv-store";
import { useToast } from "@/components/feedback/ToastProvider";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import {
	FrappeClientError,
	postFrappeJsonMethod,
} from "@/services/frappeClient";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { spacing } from "@/theme/tokens";
import { formatPosCurrency } from "../currency";
import { BankDeposit } from "./BankDeposit";
import {
	prepareDrop,
	CashDropFieldError,
	restoreDrop,
	type CashPreviewFields,
	type DropCommand,
} from "../cashDrops";

type Props = {
	preview: CashPreviewFields & {
		opening_entry: string;
		pos_profile: string;
		cashier: string;
		payments: { mode_of_payment: string; expected_amount: number }[];
	};
	currency: string;
	precision: number;
	onRecorded: (mode: string) => void;
	onBanked?: () => void;
	disabled: boolean;
};
export function ShiftCashDrops(props: Props) {
	const { companyUrl, sessionId } = useAppSession();
	if (
		!companyUrl ||
		!sessionId ||
		!(props.preview.cash_drop_controls || props.preview.cash_drops?.length)
	)
		return null;
	const key = JSON.stringify([
		"mobile-cash-drop-v1",
		companyUrl,
		props.preview.pos_profile,
		props.preview.cashier,
		props.preview.opening_entry,
	]);
	return (
		<CashDropPanel
			{...props}
			key={key}
			journal={key}
			site={companyUrl}
			sid={sessionId}
		/>
	);
}
function CashDropPanel({
	preview,
	currency,
	precision,
	onRecorded,
	onBanked,
	disabled,
	journal,
	site,
	sid,
}: Props & { journal: string; site: string; sid: string }) {
	const toast = useToast(),
		palette = useSellingPalette(),
		{ isOnline } = useNetworkStatus();
	const control = preview.cash_drop_controls,
		history = preview.cash_drops ?? [];
	const available =
		preview.payments.find((p) => p.mode_of_payment === control?.mode)
			?.expected_amount ?? 0;
	const money = (n: number) => formatPosCurrency(n, currency, precision);
	const [recovered] = useState(() => {
		try {
			return {
				command: restoreDrop(
					storage.getItemSync(journal),
					preview.pos_profile,
					preview.opening_entry,
				),
				broken: false,
			};
		} catch {
			return { command: null, broken: true };
		}
	});
	const [confirmation, setConfirmation] = useState<DropCommand | null>(null);
	const [pending, setPending] = useState(recovered.command);
	const [open, setOpen] = useState(false),
		[expanded, expand] = useState(false),
		[busy, setBusy] = useState(false);
	const [amount, setAmount] = useState(""),
		[receiver, setReceiver] = useState(""),
		[bag, setBag] = useState(""),
		[pin, setPin] = useState(""),
		[error, setError] = useState("");
	const lock = useRef(false);
	const [fieldError, setFieldError] = useState<CashDropFieldError | null>(null);
	const fieldInputs = useRef<Record<string, { focus: () => void } | null>>({});
	const clearField = (field: string) => { if (fieldError?.field === field) setFieldError(null); };
	const fieldMessage = (field: string) => fieldError?.field === field
		? <Text accessibilityRole="alert" style={{ color: palette.error }}>{fieldError.message}</Text> : null;
	const hide = () => {
		if (!lock.current) {
			setOpen(false);
			setFieldError(null);
			setPin("");
			setError("");
		}
	};
	async function send(cmd: DropCommand) {
		if (lock.current || !control || !isOnline || disabled) return;
		lock.current = true;
		setBusy(true);
		setError("");
		try {
			storage.setItemSync(journal, JSON.stringify(cmd));
			setPending(cmd);
			let name: string;
			try {
				name = await postFrappeJsonMethod<string>(
					site,
					sid,
					"vunapos.api.cash_drops.record_drop",
					{ ...cmd, pin: control.requires_pin ? pin : "" },
				);
				if (typeof name !== "string" || !name.trim())
					throw Error("No cash drop reference returned.");
			} catch (e) {
				if (
					!pending &&
					e instanceof FrappeClientError &&
					e.code === "api" &&
					[403, 417, 422].includes(e.status ?? 0)
				) {
					storage.removeItemSync(journal);
					setPending(null);
					throw e;
				}
				if (pending && e instanceof FrappeClientError && e.code === "api") {
					throw Error(
						e.message + " Check the original handover before trying again.",
					);
				}
				throw Error(
					"Handover not confirmed. Retry this same cash drop; do not hand over the money again.",
				);
			}
			storage.removeItemSync(journal);
			setPending(null);
			setOpen(false);
			setAmount("");
			setReceiver("");
			setBag("");
			toast.success("Cash drop recorded: " + name);
			onRecorded(control.mode);
		} catch (e) {
			setError(
				e instanceof Error ? e.message : "Could not record the cash drop.",
			);
		} finally {
			lock.current = false;
			setBusy(false);
			setPin("");
		}
	}
	function review() {
		if (!control || lock.current || !isOnline || disabled) return;
		setFieldError(null);
		try {
			const cmd =
				pending ??
				prepareDrop(
					preview.pos_profile,
					preview.opening_entry,
					amount,
					receiver,
					bag,
					available,
					precision,
				);
			if (control.requires_pin && !pin.trim())
				throw new CashDropFieldError("pin", "Enter the manager PIN.");
			setError("");
			Keyboard.dismiss();
			setConfirmation(cmd);
		} catch (e) {
			if (e instanceof CashDropFieldError) {
				setError("");
				setFieldError(e);
				fieldInputs.current[e.field]?.focus();
				return;
			}
			setError((e as Error).message);
		}
	}
	return (
		<View style={{ gap: spacing.sm }}>
			{control && (
				<Text style={{ color: palette.onSurfaceMuted }}>
					Expected in drawer · {money(available)}
				</Text>
			)}
			<View style={{ flexDirection: "row", alignItems: "stretch", gap: 8 }}>
				{control ? (
					<>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={
								pending ? "Review unconfirmed drop" : "Cash drop"
							}
							accessibilityState={{
								disabled: !!(
									disabled ||
									!isOnline ||
									recovered.broken ||
									(!pending && available <= 0)
								),
							}}
							disabled={
								!!(
									disabled ||
									!isOnline ||
									recovered.broken ||
									(!pending && available <= 0)
								)
							}
							onPress={() => setOpen(true)}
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
								opacity:
									disabled ||
									!isOnline ||
									recovered.broken ||
									(!pending && available <= 0)
										? 0.5
										: 1,
							}}
						>
							<MaterialCommunityIcons
								name="safe-square-outline"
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
								{pending ? "Review unconfirmed drop" : "Cash drop"}
							</Text>
						</Pressable>
					</>
				) : null}
				{control?.can_bank && control.bank && (
					<BankDeposit
						site={site}
						sid={sid}
						profile={preview.pos_profile}
						cashier={preview.cashier}
						safe={control.safe}
						bank={control.bank}
						currency={currency}
						precision={precision}
						disabled={disabled || !isOnline}
						onBanked={onBanked}
					/>
				)}
			</View>
			{recovered.broken ? (
				<Text>
					Cannot recover the last attempt. Check this shift in Desk before
					recording another drop.
				</Text>
			) : null}
			{history.length ? (
				<>
					<Button onPress={() => expand((v) => !v)}>
						{expanded ? "Hide" : "Show"} shift drops ({history.length})
					</Button>
					{expanded
						? history.map((h) => (
								<Text key={h.name}>
									{h.name} · {money(h.amount)} · {h.status}
								</Text>
							))
						: null}
				</>
			) : null}
			{open && control ? (
				<Sheet
					visible
					keyboardAware
					maxWidth={560}
					title="Cash drop"
					onClose={hide}
					footer={
						<>
							<Button
								disabled={busy}
								textColor={palette.onSurface}
								onPress={hide}
							>
								Cancel
							</Button>
							<Button
								mode="contained"
								buttonColor={palette.primary}
								textColor={palette.onPrimary}
								contentStyle={{ minHeight: 48 }}
								style={{ borderRadius: 8, flex: 1 }}
								loading={busy}
								disabled={!isOnline || busy || disabled}
								onPress={review}
							>
								{pending ? "Retry same drop" : "Continue"}
							</Button>
						</>
					}
				>
					<Text>Expected in drawer · {money(available)}</Text>
					<TextInput
						mode="outlined"
						dense
						activeOutlineColor={palette.primary}
						outlineColor={palette.border}
						style={{ backgroundColor: palette.surface }}
						label={"Amount (" + currency + ")"}
						keyboardType="decimal-pad"
						value={pending?.amount ?? amount}
						ref={(input: { focus: () => void } | null) => { fieldInputs.current.amount = input; }}
						error={fieldError?.field === "amount"}
						accessibilityHint={fieldError?.field === "amount" ? fieldError.message : undefined}
						onChangeText={value => { setAmount(value); clearField("amount"); }}
						disabled={!!pending || busy}
					/>
					{fieldMessage("amount")}
					<TextInput
						mode="outlined"
						dense
						activeOutlineColor={palette.primary}
						outlineColor={palette.border}
						style={{ backgroundColor: palette.surface }}
						label="Received by"
						value={pending?.received_by ?? receiver}
						ref={(input: { focus: () => void } | null) => { fieldInputs.current.receiver = input; }}
						error={fieldError?.field === "receiver"}
						accessibilityHint={fieldError?.field === "receiver" ? fieldError.message : undefined}
						maxLength={140}
						onChangeText={value => { setReceiver(value); clearField("receiver"); }}
						disabled={!!pending || busy}
					/>
					{fieldMessage("receiver")}
					<TextInput
						mode="outlined"
						dense
						activeOutlineColor={palette.primary}
						outlineColor={palette.border}
						style={{ backgroundColor: palette.surface }}
						label="Bag reference (optional)"
						value={pending?.bag_reference ?? bag}
						ref={(input: { focus: () => void } | null) => { fieldInputs.current.bag = input; }}
						error={fieldError?.field === "bag"}
						maxLength={140}
						onChangeText={value => { setBag(value); clearField("bag"); }}
						disabled={!!pending || busy}
					/>
					{fieldMessage("bag")}
					{control.requires_pin ? (
						<TextInput
							mode="outlined"
							dense
							activeOutlineColor={palette.primary}
							outlineColor={palette.border}
							style={{ backgroundColor: palette.surface }}
							label="Manager PIN"
							secureTextEntry
							value={pin}
							ref={(input: { focus: () => void } | null) => { fieldInputs.current.pin = input; }}
							error={fieldError?.field === "pin"}
							accessibilityHint={fieldError?.field === "pin" ? fieldError.message : undefined}
							onChangeText={value => { setPin(value); clearField("pin"); }}
							disabled={busy}
						/>
					) : null}
					{fieldMessage("pin")}
					{error ? (
						<Text accessibilityRole="alert" style={{ color: palette.error }}>
							{error}
						</Text>
					) : null}
					{!isOnline ? <Text>Reconnect to record a cash drop.</Text> : null}

					{confirmation && (
						<CashMovementConfirmation
							title={pending ? "Retry cash drop?" : "Confirm cash drop"}
							amount={money(Number(confirmation.amount))}
							details={
								"Received by " + confirmation.received_by + "\n" + control.safe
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
		</View>
	);
}
