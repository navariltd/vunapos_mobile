import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, FlatList, View } from "react-native";
import { Button, Text } from "react-native-paper";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { formatPosCurrency } from "@/features/pos/currency";
import { usePolledResource } from "@/features/restaurant/hooks/usePolledResource";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { getVunaMethod, postVunaMethod } from "@/services/frappeClient";
import { registerRealtimeRefresh } from "@/sync/realtimeInvalidation";
import { spacing } from "@/theme/tokens";
import { useAppearance } from "@/theme/AppearanceProvider";

type Props = { profile?: string; currency: string; precision: number };
type Row = {
	name: string;
	customer_name?: string;
	customer?: string;
	currency?: string;
	grand_total: number;
	rounded_total?: number;
	queued_at?: string;
	queue_status: "Queued" | "Processing" | "Failed" | "Requires Review";
	queue_attempts: number;
	queue_error?: string;
};
export function CheckoutQueue({ profile, currency, precision }: Props) {
	const { companyUrl, sessionId } = useAppSession();
	const { isOnline } = useNetworkStatus();
	if (!isOnline)
		return (
			<Text>Reconnect to view the checkout queue or retry a submission.</Text>
		);
	if (!profile || !companyUrl || !sessionId)
		return <Text>Open an active POS shift to view its checkout queue.</Text>;
	return (
		<LiveQueue
			key={JSON.stringify([companyUrl, sessionId, profile])}
			site={companyUrl}
			sid={sessionId}
			profile={profile}
			currency={currency}
			precision={precision}
		/>
	);
}
function LiveQueue({
	site,
	sid,
	profile,
	currency,
	precision,
}: Required<Props> & { site: string; sid: string }) {
	const { palette } = useAppearance();
	const alive = useRef(true),
		lock = useRef(false);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const [revision, reload] = useState(0),
		[busy, setBusy] = useState(""),
		[notice, setNotice] = useState("");
	const read = useCallback(
		() =>
			getVunaMethod<Row[]>(site, sid, "vunapos.api.sales.get_checkout_queue", {
				pos_profile: profile,
			}),
		[site, sid, profile],
	);
	const queue = usePolledResource("checkout-queue:" + revision, read, {
		intervalMs: 30000,
	});
	const { refresh } = queue;
	useEffect(
		() =>
			registerRealtimeRefresh("checkout-queue", (event) => {
				if (
					event &&
					typeof event === "object" &&
					"pos_profile" in event &&
					event.pos_profile === profile
				)
					return refresh();
			}),
		[profile, refresh],
	);
	async function retry(name: string) {
		if (!alive.current || lock.current) return;
		lock.current = true;
		setBusy(name);
		setNotice("");
		try {
			await postVunaMethod(
				site,
				sid,
				"vunapos.api.sales.retry_queued_invoice",
				{ pos_profile: profile, invoice_name: name },
			);
			if (alive.current) setNotice(name + " was sent for submission.");
		} catch (e) {
			if (alive.current)
				setNotice(
					(e instanceof Error ? e.message : "Submission retry not confirmed.") +
						" Check the updated queue before retrying.",
				);
		} finally {
			if (alive.current) {
				reload((n) => n + 1);
				setBusy("");
			}
			lock.current = false;
		}
	}
	return (
		<FlatList
			data={queue.error ? [] : (queue.data ?? [])}
			keyExtractor={(row) => row.name}
			contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.sm }}
			ListHeaderComponent={
				<>
					<View
						style={{
							flexDirection: "row",
							alignItems: "center",
							justifyContent: "space-between",
						}}
					>
						<Text variant="titleMedium">Current shift</Text>
						<Button
							disabled={!!busy || queue.isLoading}
							onPress={() => void refresh()}
						>
							Refresh
						</Button>
					</View>
					{notice ? (
						<Text accessibilityLiveRegion="polite">{notice}</Text>
					) : null}
				</>
			}
			ListEmptyComponent={
				<Text>
					{queue.error ||
						(queue.isLoading
							? "Loading checkout queue…"
							: "No invoices are waiting for submission or review.")}
				</Text>
			}
			renderItem={({ item }) => (
				<View
					style={{
						gap: 4,
						paddingVertical: spacing.sm,
						borderBottomWidth: 1,
						borderColor: palette.border,
					}}
				>
					<Text variant="titleMedium">
						{item.name} · {item.queue_status}
					</Text>
					<Text>
						{item.customer_name || item.customer} ·{" "}
						{formatPosCurrency(
							item.rounded_total || item.grand_total,
							item.currency || currency,
							precision,
						)}
					</Text>
					<Text variant="bodySmall">
						{item.queue_attempts} submission attempts
						{item.queued_at ? " · " + item.queued_at.split(".")[0] : ""}
					</Text>
					{item.queue_error ? <Text>{item.queue_error}</Text> : null}
					{item.queue_status === "Requires Review" ? (
						<Text>
							Ask a supervisor to review this invoice. Do not collect payment
							again.
						</Text>
					) : null}
					{item.queue_status === "Failed" ? (
						<Button
							mode="outlined"
							disabled={!!busy || queue.isLoading}
							loading={busy === item.name}
							onPress={() =>
								Alert.alert(
									"Retry submission?",
									item.name +
										" will be submitted again without collecting another payment.",
									[
										{ text: "Cancel", style: "cancel" },
										{ text: "Retry", onPress: () => void retry(item.name) },
									],
								)
							}
						>
							Retry submission
						</Button>
					) : null}
				</View>
			)}
		/>
	);
}
