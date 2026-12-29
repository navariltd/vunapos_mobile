import { useEffect, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import {
	ActivityIndicator,
	Button,
	IconButton,
	Text,
	TextInput,
	RadioButton,
} from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { getVunaMethod } from "@/services/frappeClient";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { StockStatus } from "@/features/stock/StockDocumentUi";
import { ReturnRequests } from "./ReturnRequests";
import { ReturnSourcePicker } from "./ReturnSourcePicker";

import { Sheet } from "@/features/restaurant/components/Sheet";

const api = "vunapos.api.return_requests.";
type Row = {
	name: string;
	status: string;
	initiation_date: string;
	return_context: "Customer" | "Depot";
	customer?: string;
	vunapos_return_source_type: string;
	vunapos_return_source: string;
};
export function ReturnHistory({
	profile,
	close = () => {},
}: {
	profile: string;
	close?: () => void;
}) {
	const { companyUrl, sessionId } = useAppSession();
	const { isOnline } = useNetworkStatus();
	const [contexts, setContexts] = useState<("Customer" | "Depot")[] | null>(
		null,
	);
	useEffect(() => {
		const ac = new AbortController();
		if (companyUrl && sessionId && isOnline)
			void getVunaMethod<{ customer: boolean; depot: boolean }>(
				companyUrl,
				sessionId,
				api + "capabilities",
				{ pos_profile: profile },
				ac.signal,
			)
				.then((cap) => {
					if (!ac.signal.aborted)
						setContexts([
							...(cap.customer ? ["Customer" as const] : []),
							...(cap.depot ? ["Depot" as const] : []),
						]);
				})
				.catch(() => {
					if (!ac.signal.aborted) setContexts([]);
				});
		return () => ac.abort();
	}, [companyUrl, sessionId, isOnline, profile]);
	if (!companyUrl || !sessionId) return null;
	if (!isOnline && !contexts)
		return <Text>Reconnect to load return requests.</Text>;
	if (!contexts) return <ActivityIndicator />;
	if (!contexts.length)
		return (
			<View>
				<Button onPress={close}>Back</Button>
				<Text>Return requests are unavailable for this profile.</Text>
			</View>
		);
	return (
		<History
			key={JSON.stringify([companyUrl, sessionId, profile])}
			profile={profile}
			companyUrl={companyUrl}
			sessionId={sessionId}
			close={close}
			contexts={contexts}
		/>
	);
}
function History({
	profile,
	companyUrl,
	sessionId,
	close,
	contexts,
}: {
	profile: string;
	companyUrl: string;
	sessionId: string;
	close: () => void;
	contexts: ("Customer" | "Depot")[];
}) {
	const palette = useSellingPalette(),
		{ isOnline } = useNetworkStatus();
	const [status, setStatus] = useState("all"),
		[query, setQuery] = useState(""),
		[search, setSearch] = useState("");
	const [filterOpen, setFilterOpen] = useState(false);
	const [draftStatus, setDraftStatus] = useState("all");
	const [start, setStart] = useState(0),
		[revision, setRevision] = useState(0);
	const [rows, setRows] = useState<Row[]>([]),
		[more, setMore] = useState(false),
		[error, setError] = useState("");
	const [loadedKey, setLoadedKey] = useState("");
	const [rowsScope, setRowsScope] = useState("");
	const scope = JSON.stringify([profile, status, search]);
	const requestKey = JSON.stringify([scope, start, revision, isOnline]);
	const loading = isOnline && loadedKey !== requestKey;
	const [selected, setSelected] = useState<Row | null>(null);
	const [creating, setCreating] = useState(false);
	const pending = useRef(false);
	useEffect(() => {
		const timer = setTimeout(() => {
			setSearch(query);
			setStart(0);
		}, 300);
		return () => clearTimeout(timer);
	}, [query]);
	useEffect(() => {
		const ac = new AbortController();
		if (!isOnline) return;
		pending.current = true;
		void getVunaMethod<Row[]>(
			companyUrl,
			sessionId,
			api + "history",
			{
				pos_profile: profile,
				docstatus: status,
				query: search,
				start: String(start),
			},
			ac.signal,
		)
			.then((page) => {
				if (ac.signal.aborted) return;
				setRows((previous) =>
					Array.from(
						new Map(
							[...(start ? previous : []), ...page.slice(0, 20)].map((row) => [
								row.name,
								row,
							]),
						).values(),
					),
				);
				setMore(page.length > 20);
				setRowsScope(scope);
				setError("");
			})
			.catch((e) => {
				if (!ac.signal.aborted)
					setError(e instanceof Error ? e.message : "Unable to load requests.");
			})
			.finally(() => {
				if (!ac.signal.aborted) {
					pending.current = false;
					setLoadedKey(requestKey);
				}
			});
		return () => ac.abort();
	}, [
		companyUrl,
		sessionId,
		profile,
		status,
		search,
		start,
		revision,
		isOnline,
		scope,
		requestKey,
	]);
	return (
		<SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
			<View
				style={{
					flexDirection: "row",
					alignItems: "center",
					gap: 8,
					paddingHorizontal: 8,
				}}
			>
				<IconButton
					icon="arrow-left"
					accessibilityLabel="Back"
					onPress={close}
				/>
				<Text variant="titleMedium" style={{ flex: 1 }}>
					Return Requests
				</Text>
				<Button
					icon="plus"
					mode="contained"
					buttonColor={palette.primary}
					textColor={palette.onPrimary}
					disabled={!isOnline}
					onPress={() => setCreating(true)}
				>
					New
				</Button>
			</View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12 }}>
              <TextInput mode="outlined" label="Search requests" value={query} onChangeText={setQuery} style={{ flex: 1, marginVertical: 8 }} />
              <IconButton icon="filter-variant" accessibilityLabel="Return request filters"
                iconColor={status !== "all" ? palette.primary : palette.onSurface}
                onPress={() => { setDraftStatus(status); setFilterOpen(true); }} />
              {status !== "all" && <Text style={{ color: palette.primary }}>1</Text>}
            </View>
            {filterOpen && <Sheet visible title="Filters" maxWidth={440} onClose={() => setFilterOpen(false)}
              footer={<View style={{ flexDirection: "row", gap: 8 }}>
                <Button mode="outlined" onPress={() => setDraftStatus("all")}>Clear</Button>
                <Button mode="contained" buttonColor={palette.primary} textColor={palette.onPrimary} style={{ flex: 1 }}
                  onPress={() => { setStatus(draftStatus); setStart(0); setFilterOpen(false); }}>Apply</Button>
              </View>}>
              <Text variant="labelLarge">Status</Text>
              <RadioButton.Group value={draftStatus} onValueChange={setDraftStatus}>
                {[["0", "Draft"], ["1", "Submitted"], ["2", "Cancelled"]].map(([value, label]) =>
                  <RadioButton.Item key={value} value={value} label={label} color={palette.primary} />)}
              </RadioButton.Group>
            </Sheet>}
			{!isOnline && <Text>Reconnect to load return requests.</Text>}
			{error && (
				<View>
					<Text accessibilityRole="alert">{error}</Text>
					<Button onPress={() => setRevision((v) => v + 1)}>Retry</Button>
				</View>
			)}
			<FlatList
				data={rowsScope === scope ? rows : []}
				keyExtractor={(row) => row.name}
				contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
				onEndReachedThreshold={0.3}
				onEndReached={() => {
					if (more && !loading && !pending.current && !error && isOnline) {
						pending.current = true;
						setStart((v) => v + 20);
					}
				}}
				ListEmptyComponent={
					!loading && !error ? <Text>No return requests.</Text> : null
				}
				ListFooterComponent={loading ? <ActivityIndicator /> : null}
				renderItem={({ item }) => (
					<View
						style={{
							borderBottomWidth: 1,
							borderColor: palette.border,
							paddingVertical: 12,
						}}
					>
						<Button
							contentStyle={{ justifyContent: "flex-start" }}
							disabled={!isOnline}
							onPress={() => setSelected(item)}
						>
							{item.name}
						</Button>
						<View
							style={{ flexDirection: "row", gap: 8, alignItems: "center" }}
						>
							<View style={{ flex: 1 }}>
								<Text>
									{item.customer || item.return_context} ·{" "}
									{item.vunapos_return_source}
								</Text>
								<Text variant="bodySmall">
									{item.initiation_date
										?.slice(0, 10)
										.split("-")
										.reverse()
										.join("/")}
								</Text>
							</View>
							<StockStatus label={item.status} />
						</View>
					</View>
				)}
			/>
			{selected && (
				<ReturnRequests
					profile={profile}
					context={selected.return_context}
					sourceDoctype={selected.vunapos_return_source_type}
					sourceName={selected.vunapos_return_source}
					initialName={selected.name}
					onNavigate={() => setSelected(null)}
					onClose={() => {
						setSelected(null);
						setStart(0);
						setRevision((v) => v + 1);
					}}
				/>
			)}
			{creating && (
				<ReturnSourcePicker
					profile={profile}
					contexts={contexts}
					onClose={() => {
						setCreating(false);
						setStart(0);
						setRevision((v) => v + 1);
					}}
				/>
			)}
		</SafeAreaView>
	);
}
