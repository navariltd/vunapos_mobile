import { useRef, useState } from "react";
import { Alert, Modal, View } from "react-native";
import { Button, Text, TextInput } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import storage from "expo-sqlite/kv-store";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useToast } from "@/components/feedback/ToastProvider";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import {
	FrappeClientError,
	postFrappeJsonMethod,
} from "@/services/frappeClient";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing } from "@/theme/tokens";
import { formatPosCurrency } from "../currency";
import { BankDeposit } from "./BankDeposit";
import {
	prepareDrop,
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
		{ palette } = useAppearance(),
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
	const hide = () => {
		if (!lock.current) {
			setOpen(false);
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
		if (!control) return;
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
				throw Error("Enter the manager PIN.");
			setError("");
			Alert.alert(
				pending ? "Retry cash drop?" : "Confirm cash drop",
				money(Number(cmd.amount)) +
					" to " +
					cmd.received_by +
					" · " +
					control.safe,
				[
					{ text: "Cancel", style: "cancel" },
					{ text: pending ? "Retry" : "Record", onPress: () => void send(cmd) },
				],
			);
		} catch (e) {
			setError((e as Error).message);
		}
	}
	return (
		<View
			style={{
				padding: spacing.md,
				gap: spacing.xs,
				borderRadius: 12,
				borderWidth: 1,
				borderColor: palette.border,
			}}
		>
			<Text variant="titleMedium">Cash drops</Text>
			{control ? (
				<>
					<Text>Expected in drawer · {money(available)}</Text>
					<Button
						mode="outlined"
						disabled={
							disabled ||
							!isOnline ||
							recovered.broken ||
							(!pending && available <= 0)
						}
						onPress={() => setOpen(true)}
					>
						{pending ? "Review unconfirmed drop" : "Record cash drop"}
					</Button>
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
				<Modal visible animationType="slide" onRequestClose={hide}>
					<SafeAreaView
						style={{ flex: 1, backgroundColor: palette.background }}
					>
						<KeyboardAwareFormScroll
							contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
						>
							<Text variant="headlineSmall">Cash handover</Text>
							<Text>
								{control.mode} → {control.safe}
							</Text>
							<Text>Expected in drawer · {money(available)}</Text>
							<TextInput
								mode="outlined"
								label={"Amount (" + currency + ")"}
								keyboardType="decimal-pad"
								value={pending?.amount ?? amount}
								onChangeText={setAmount}
								disabled={!!pending || busy}
							/>
							<TextInput
								mode="outlined"
								label="Received by"
								value={pending?.received_by ?? receiver}
								maxLength={140}
								onChangeText={setReceiver}
								disabled={!!pending || busy}
							/>
							<TextInput
								mode="outlined"
								label="Bag reference (optional)"
								value={pending?.bag_reference ?? bag}
								maxLength={140}
								onChangeText={setBag}
								disabled={!!pending || busy}
							/>
							{control.requires_pin ? (
								<TextInput
									mode="outlined"
									label="Manager PIN"
									secureTextEntry
									value={pin}
									onChangeText={setPin}
									disabled={busy}
								/>
							) : null}
							{error ? <Text accessibilityRole="alert">{error}</Text> : null}
							{!isOnline ? <Text>Reconnect to record a cash drop.</Text> : null}
							<Button
								mode="contained"
								loading={busy}
								disabled={!isOnline || busy || disabled}
								onPress={review}
							>
								{pending ? "Retry same drop" : "Review handover"}
							</Button>
							<Button disabled={busy} onPress={hide}>
								Back
							</Button>
						</KeyboardAwareFormScroll>
					</SafeAreaView>
				</Modal>
			) : null}
		</View>
	);
}
