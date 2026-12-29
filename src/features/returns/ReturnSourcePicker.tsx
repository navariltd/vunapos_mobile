import { useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import {
	ActivityIndicator,
	Button,
	IconButton,
	Text,
	TextInput,
} from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { getVunaMethod } from "@/services/frappeClient";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { ReturnRequests } from "./ReturnRequests";
type Context = "Customer" | "Depot";
type Source = {
	name: string;
	doctype: string;
	posting_date: string;
	customer?: string;
	customer_name?: string;
};
export function ReturnSourcePicker({
	profile,
	contexts,
	onClose,
}: {
	profile: string;
	contexts: Context[];
	onClose: () => void;
}) {
	const { companyUrl, sessionId } = useAppSession(),
		{ isOnline } = useNetworkStatus(),
		palette = useSellingPalette();
	const [context, setContext] = useState(contexts[0]),
		[query, setQuery] = useState(""),
		[search, setSearch] = useState("");
	const [start, setStart] = useState(0),
		[revision, setRevision] = useState(0),
		[selected, setSelected] = useState<Source | null>(null);
	const [result, setResult] = useState<{
		scope: string;
		key: string;
		rows: Source[];
		more: boolean;
		error: string;
	} | null>(null);
	const pending = useRef(false);
	const scope = JSON.stringify([
			companyUrl,
			sessionId,
			profile,
			context,
			search,
		]),
		key = JSON.stringify([scope, start, revision]);
	const loading = isOnline && result?.key !== key,
		rows = result?.scope === scope ? result.rows : [];
	useEffect(() => {
		const timer = setTimeout(() => {
			setSearch(query);
			setStart(0);
		}, 300);
		return () => clearTimeout(timer);
	}, [query]);
	useEffect(() => {
		if (!companyUrl || !sessionId || !isOnline) return;
		const ac = new AbortController();
		pending.current = true;
		void getVunaMethod<Source[]>(
			companyUrl,
			sessionId,
			"vunapos.api.return_requests.sources",
			{ pos_profile: profile, context, query: search, start: String(start) },
			ac.signal,
		)
			.then((page) => {
				if (ac.signal.aborted) return;
				setResult((old) => ({
					scope,
					key,
					rows: Array.from(
						new Map(
							[
								...(start && old?.scope === scope ? old.rows : []),
								...page.slice(0, 20),
							].map((row) => [row.name, row]),
						).values(),
					),
					more: page.length > 20,
					error: "",
				}));
			})
			.catch((e) => {
				if (!ac.signal.aborted)
					setResult((old) => ({
						scope,
						key,
						rows: old?.scope === scope ? old.rows : [],
						more: false,
						error:
							e instanceof Error
								? e.message
								: "Unable to load source documents.",
					}));
			})
			.finally(() => {
				if (!ac.signal.aborted) pending.current = false;
			});
		return () => ac.abort();
	}, [
		companyUrl,
		sessionId,
		isOnline,
		profile,
		context,
		search,
		start,
		scope,
		key,
		revision,
	]);
	if (selected)
		return (
			<ReturnRequests
				profile={profile}
				context={context}
				sourceDoctype={selected.doctype}
				sourceName={selected.name}
				startCreate
				onClose={onClose}
				onNavigate={onClose}
			/>
		);
	return (
		<Modal visible animationType="slide" onRequestClose={onClose}>
			<SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
				<View
					style={{
						flexDirection: "row",
						alignItems: "center",
						paddingHorizontal: 8,
					}}
				>
					<IconButton
						icon="arrow-left"
						accessibilityLabel="Back to return requests"
						onPress={onClose}
					/>
					<View>
						<Text variant="titleMedium">New return request</Text>
						<Text variant="bodySmall">Select source document</Text>
					</View>
				</View>
				{contexts.length > 1 && (
					<View style={{ flexDirection: "row", paddingHorizontal: 12 }}>
						{contexts.map((value) => (
							<Button
								key={value}
								style={{ flex: 1 }}
								textColor={
									context === value ? palette.primary : palette.onSurfaceMuted
								}
								onPress={() => {
									setContext(value);
									setQuery("");
									setSearch("");
									setStart(0);
								}}
							>
								{value === "Customer" ? "Customer return" : "Depot return"}
							</Button>
						))}
					</View>
				)}
				<TextInput
					mode="outlined"
					label={
						context === "Customer"
							? "Search invoice or customer"
							: "Search received stock entries"
					}
					value={query}
					onChangeText={setQuery}
					style={{ margin: 12 }}
				/>
				{!isOnline && <Text>Reconnect to select a source document.</Text>}
				{result?.key === key && result.error ? (
					<View>
						<Text accessibilityRole="alert">{result.error}</Text>
						<Button onPress={() => setRevision((v) => v + 1)}>Retry</Button>
					</View>
				) : null}
				<FlatList
					data={rows}
					keyExtractor={(row) => row.name}
					contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
					keyboardShouldPersistTaps="handled"
					onEndReachedThreshold={0.3}
					onEndReached={() => {
						if (
							isOnline &&
							!pending.current &&
							!loading &&
							result?.key === key &&
							result.more &&
							!result.error
						) {
							pending.current = true;
							setStart((v) => v + 20);
						}
					}}
					ListFooterComponent={loading ? <ActivityIndicator /> : null}
					ListEmptyComponent={
						!loading && !result?.error ? (
							<Text>No eligible source documents.</Text>
						) : null
					}
					renderItem={({ item }) => (
						<Pressable
							accessibilityRole="button"
							disabled={!isOnline}
							onPress={() => setSelected(item)}
							style={{
								paddingVertical: 16,
								borderBottomWidth: 1,
								borderColor: palette.border,
								gap: 4,
							}}
						>
							<Text variant="titleSmall">{item.name}</Text>
							<View style={{ flexDirection: "row", gap: 8 }}>
								<Text style={{ flex: 1, color: palette.onSurfaceMuted }}>
									{item.customer_name || item.customer || "Received stock"}
								</Text>
								<Text variant="bodySmall">
									{item.posting_date
										?.slice(0, 10)
										.split("-")
										.reverse()
										.join("/")}
								</Text>
							</View>
						</Pressable>
					)}
				/>
			</SafeAreaView>
		</Modal>
	);
}
