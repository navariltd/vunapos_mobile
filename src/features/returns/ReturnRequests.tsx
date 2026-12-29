import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Modal, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import {
	ActivityIndicator,
	Button,
	IconButton,
	List,
	Text,
	TextInput,
} from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { PosCheckoutLinkComboBox } from "@/features/pos/components/PosCheckoutFieldsCard";
import {
	StockActions,
	StockFooter,
	StockItems,
	StockSection,
	StockStatus,
	StockValue,
} from "@/features/stock/StockDocumentUi";
import {
	FrappeClientError,
	getVunaMethod,
	postVunaJsonMethod,
} from "@/services/frappeClient";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { ReturnItemSelector } from "./ReturnItemSelector";
import {
	returnForm,
	returnPayload,
	type ReturnForm,
	type ReturnPreview,
	type ReturnRecord,
} from "./model";

type Props = {
	profile: string;
	context: "Customer" | "Depot";
	sourceDoctype: string;
	sourceName: string;
	initialName?: string;
	startCreate?: boolean;
	onClose?: () => void;
	onNavigate?: () => void;
};
type Read = <T>(
	method: string,
	args?: Record<string, string>,
	signal?: AbortSignal,
) => Promise<T>;
type Row = { name: string; status: string };
const prefix = "vunapos.api.return_requests.";
const message = (error: unknown) =>
	error instanceof Error
		? error.message
		: "Could not complete the return request. Check its status before trying again.";

/** Scope every request and editor to the signed-in company, profile and source. */
export function ReturnRequests(props: Props) {
	const { companyUrl, sessionId } = useAppSession();
	if (!companyUrl || !sessionId || !props.profile) return null;
	return (
		<ScopedRequests
			key={JSON.stringify([
				companyUrl,
				sessionId,
				props.profile,
				props.context,
				props.sourceDoctype,
				props.sourceName,
			])}
			{...props}
			companyUrl={companyUrl}
			sessionId={sessionId}
		/>
	);
}

function ReturnLink({
	read,
	field,
	label,
	value,
	onChange,
	disabled,
	invalid,
}: {
	read: Read;
	field: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	disabled: boolean;
	invalid?: boolean;
}) {
	const load = useCallback(
		async (query: string, signal: AbortSignal) =>
			(await read<{ name: string }[]>("options", { field, query }, signal)).map(
				(row) => ({ value: row.name, label: row.name }),
			),
		[read, field],
	);
	return (
		<View style={{ gap: 4 }}>
			<Text variant="bodySmall">{label}</Text>
			<PosCheckoutLinkComboBox
				field={{
					doctype: "Sales Invoice",
					fieldtype: "Link",
					fieldname: field,
					label,
				}}
				loadOptions={load}
				value={value}
				onChange={(_field, selected) => onChange(selected)}
				disabled={disabled}
				invalid={invalid}
			/>
		</View>
	);
}

function ScopedRequests({
	companyUrl,
	sessionId,
	profile,
	context,
	sourceDoctype,
	sourceName,
	initialName,
	startCreate,
	onClose,
	onNavigate,
}: Props & { companyUrl: string; sessionId: string }) {
	const compact = useWindowDimensions().width < 768;
	const palette = useSellingPalette();
	const { invalidateSession } = useAppSession();
	const { isOnline } = useNetworkStatus();
	const [enabled, setEnabled] = useState(false);
	const [rows, setRows] = useState<Row[]>([]);
	const [more, setMore] = useState(false);
	const [listError, setListError] = useState("");
	const [loadedRevision, setLoadedRevision] = useState<number | null>(null);
	const [revision, refresh] = useState(0);
	const loading = isOnline && loadedRevision !== revision;
	const [visible, setVisible] = useState(false);
	const [selecting, setSelecting] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [form, setForm] = useState<ReturnForm | null>(null);
	const [record, setRecord] = useState<ReturnRecord | null>(null);
	const [viewingName, setViewingName] = useState("");
	const [attempted, setAttempted] = useState(false);
	const lock = useRef(false);
	const initialOpened = useRef(false);
	const read: Read = useCallback(
		(method, args = {}, signal) =>
			getVunaMethod(
				companyUrl,
				sessionId,
				prefix + method,
				{
					pos_profile: profile,
					context,
					source_doctype: sourceDoctype,
					source_name: sourceName,
					...args,
				},
				signal,
			),
		[companyUrl, sessionId, profile, context, sourceDoctype, sourceName],
	);
	const write = <T,>(method: string, args: Record<string, unknown>) =>
		postVunaJsonMethod<T>(companyUrl, sessionId, prefix + method, {
			pos_profile: profile,
			context,
			source_doctype: sourceDoctype,
			source_name: sourceName,
			...args,
		});

	useEffect(() => {
		if (!isOnline) return;
		const ac = new AbortController();
		void (async () => {
			const cap = await read<{ customer: boolean; depot: boolean }>(
				"capabilities",
				{},
				ac.signal,
			);
			if (ac.signal.aborted) return;
			const allowed = context === "Customer" ? cap.customer : cap.depot;
			setEnabled(allowed);
			if (!allowed) return;
			const page = await read<Row[]>("for_source", {}, ac.signal);
			if (!ac.signal.aborted) {
				setRows(page.slice(0, 20));
				setMore(page.length > 20);
				setListError("");
			}
		})()
			.catch((e) => {
				if (ac.signal.aborted) return;
				if (e instanceof FrappeClientError && e.code === "session")
					void invalidateSession();
				setListError(message(e));
			})
			.finally(() => {
				if (!ac.signal.aborted) setLoadedRevision(revision);
			});
		return () => ac.abort();
	}, [read, context, isOnline, revision, invalidateSession]);

	async function run(task: () => Promise<void>) {
		if (lock.current || !isOnline) return;
		lock.current = true;
		setBusy(true);
		setError("");
		try {
			await task();
		} catch (e) {
			if (e instanceof FrappeClientError && e.code === "session")
				void invalidateSession();
			setError(message(e));
		} finally {
			lock.current = false;
			setBusy(false);
		}
	}
	useEffect(() => {
		if (
			(initialName || startCreate) &&
			isOnline &&
			!initialOpened.current
		) {
			initialOpened.current = true;
			if (initialName) open(initialName);
			else create();
		}
	});
	function close() {
		if (!lock.current) {
			if (selecting) {
				setSelecting(false);
				return;
			}
			setVisible(false);
			onClose?.();
			setError("");
		}
	}
	function create() {
		setSelecting(false);
		setAttempted(false);
		setViewingName("");
		setRecord(null);
		setForm(null);
		setVisible(true);
		void run(async () => {
			setForm(returnForm(await read<ReturnPreview>("preview")));
			setSelecting(true);
		});
	}
	function open(name: string) {
		setViewingName(name);
		setRecord(null);
		setForm(null);
		setVisible(true);
		void run(async () =>
			setRecord(await read<ReturnRecord>("details", { name })),
		);
	}
	function edit() {
		if (!record) return;
		const current = record;
		void run(async () => {
			const preview = await read<ReturnPreview>("preview", {
				name: current.name,
			});
			setForm(returnForm(preview, current));
			setAttempted(false);
			setRecord(null);
		});
	}
	function save() {
		if (!form) return;
		setAttempted(true);
		void run(async () => {
			const saved = await write<ReturnRecord>(
				"save",
				returnPayload(form, context),
			);
			setRecord(saved);
			setForm(null);
			refresh((value) => value + 1);
		});
	}
	function transition(action: string) {
		if (!record) return;
		const current = record;
		void run(async () => {
			try {
				setRecord(
					await write<ReturnRecord>("perform_action", {
						name: current.name,
						modified: current.modified,
						action,
					}),
				);
			} catch (e) {
				// A lost response is not proof of failure. Reload authoritative state; never replay automatically.
				try {
					setRecord(
						await read<ReturnRecord>("details", { name: current.name }),
					);
				} catch {
					/* Retain prior context and show the original error. */
				}
				throw e;
			} finally {
				refresh((value) => value + 1);
			}
		});
	}
	function choose(action: { action: string; next_state: string }) {
		if (
			record?.actions.find((row) => row.action === action.action)
				?.next_docstatus === 2
		) {
			Alert.alert(action.action, `Apply ${action.action} to ${record.name}?`, [
				{ text: "Back", style: "cancel" },
				{
					text: action.action,
					style: "destructive",
					onPress: () => transition(action.action),
				},
			]);
		} else transition(action.action);
	}
	function change(values: Partial<ReturnForm>) {
		setForm((current) => (current ? { ...current, ...values } : current));
	}
	const disabled = busy || !isOnline;
	if (!enabled && !initialName && !startCreate) return null;
	return (
		<StockSection title="Return requests">
			<Button mode="outlined" icon="plus" disabled={disabled} onPress={create}>
				Request return
			</Button>
			{loading && <ActivityIndicator />}
			{!!listError && (
				<>
					<Text accessibilityRole="alert" style={{ color: palette.error }}>
						{listError}
					</Text>
					<Button
						disabled={disabled}
						onPress={() => refresh((value) => value + 1)}
					>
						Retry
					</Button>
				</>
			)}
			{!loading && !listError && !rows.length && (
				<Text>No return requests.</Text>
			)}
			{rows.map((row) => (
				<RequestRow
					key={row.name}
					row={row}
					disabled={disabled}
					onOpen={open}
				/>
			))}
			{more && (
				<Button
					disabled={disabled || loading}
					onPress={() =>
						void run(async () => {
							const page = await read<Row[]>("for_source", {
								start: String(rows.length),
							});
							setRows((old) => [...old, ...page.slice(0, 20)]);
							setMore(page.length > 20);
						})
					}
				>
					Show more requests
				</Button>
			)}
			{!visible && !!error && (
				<Text accessibilityRole="alert" style={{ color: palette.error }}>
					{error}
				</Text>
			)}
			<Modal visible={visible} onRequestClose={close} animationType="slide">
				<SafeAreaView style={{ flex: 1, backgroundColor: palette.surface }}>
					{selecting && form ? (
						<ReturnItemSelector
							initial={form.rows}
							source={sourceName}
							disabled={disabled}
							onCancel={() => setSelecting(false)}
							onConfirm={(rows) => {
								change({ rows });
								setSelecting(false);
								setError("");
							}}
						/>
					) : (
						<>
							<View
								style={{
									flexDirection: "row",
									alignItems: "center",
									borderBottomWidth: 1,
									borderColor: palette.borderSubtle,
								}}
							>
								<IconButton
									icon="arrow-left"
									accessibilityLabel="Back to document"
									onPress={close}
									disabled={busy}
								/>
								<View
									style={{ flex: 1, paddingVertical: 12, paddingRight: 12 }}
								>
									<Text variant="titleMedium">
										{record?.name || form?.editing?.name || "Request return"}
									</Text>
									<Text variant="bodySmall">{sourceName}</Text>
								</View>
							</View>
							<KeyboardAwareFormScroll
								style={{ flex: 1 }}
								contentContainerStyle={{ padding: 16, gap: 12 }}
							>
								{busy && <ActivityIndicator />}
								{!isOnline && (
									<Text accessibilityRole="alert">
										Reconnect to continue. Your form is still here.
									</Text>
								)}
								{!!error && (
									<Text
										accessibilityRole="alert"
										style={{ color: palette.error }}
									>
										{error}
									</Text>
								)}
								{record ? (
									<>
										<StockStatus label={record.state || record.status} />
										{record.stock_notices?.map((notice) => (
											<Text key={notice}>{notice}</Text>
										))}
										{!!record.stock_entries?.length && (
											<StockSection title="Material transfers">
												{record.stock_entries.map((entry) => (
													<View
														key={entry.name}
														style={{
															flexDirection: "row",
															alignItems: "center",
															gap: 8,
														}}
													>
														<Button
															disabled={!entry.can_open || disabled}
															style={{ flex: 1 }}
															onPress={() => {
																setVisible(false);
																(onNavigate || onClose)?.();
																router.push({
																	pathname: "/stock-document",
																	params: { kind: "entry", name: entry.name, edit: entry.docstatus === 0 ? "1" : undefined },
																});
															}}
														>
															{entry.name}
														</Button>
														<StockStatus
															label={
																entry.docstatus === 1 ? "Submitted" : "Draft"
															}
														/>
													</View>
												))}
											</StockSection>
										)}
										<StockItems mobileLayout="summary"
											columns={["Item", "Requested"]}
											rows={record.items.map((item) => [
												<View key="item" style={{ gap: 4 }}>
													<Text variant="titleSmall">{item.item_name}</Text>
													<Text variant="bodySmall">{item.item_code}</Text>
													{!!item.batch_no && (
														<Text>Batch · {item.batch_no}</Text>
													)}
													{!!item.serial_no && (
														<Text>Serials · {item.serial_no}</Text>
													)}
													<Text>{item.return_reason_notes}</Text>
												</View>,
												<View key="quantity">
													<Text style={{ fontVariant: ["tabular-nums"] }}>
														{item.requested_return_qty} {item.uom}
													</Text>
													{item.stock_uom && item.stock_uom !== item.uom && (
														<Text variant="bodySmall">
															Stock unit · {item.stock_uom}
														</Text>
													)}
													{item.received_qty != null && (
														<Text variant="bodySmall">
															Received · {item.received_qty}
														</Text>
													)}
													{item.remaining_qty != null && (
														<Text variant="bodySmall">
															Remaining · {item.remaining_qty}
														</Text>
													)}
												</View>,
											])}
										/>
										<StockValue
											label="Return warehouse"
											value={record.return_warehouse}
										/>
										<StockValue
											label="Delivery method"
											value={record.delivery_method}
										/>
										{record.sources.map((source) => (
											<StockValue
												key={`${source.document_type}:${source.source_document}`}
												label={source.source_document}
												value={source.pickup_address || source.document_type}
											/>
										))}
									</>
								) : form ? (
									<>
										<Text variant="bodySmall">
											Saving creates a draft, not a refund or stock movement.
										</Text>
										<View
											style={{
												flexDirection: "row",
												alignItems: "center",
												justifyContent: "space-between",
											}}
										>
											<Text variant="titleSmall">Items to return</Text>
											<Button
												mode="outlined"
												disabled={disabled}
												onPress={() => setSelecting(true)}
											>
												{form.rows.some((row) => Number(row.quantity) > 0)
													? "Edit items"
													: "Add items"}
											</Button>
										</View>
										<StockItems mobileLayout="summary"
											columns={["Item", "Quantity"]}
											rows={form.rows
												.filter((row) => Number(row.quantity) > 0)
												.map((row) => [
													<View key="item">
														<Text variant="titleSmall">
															{row.item.item_name}
														</Text>
														<Text variant="bodySmall">
															{row.item.item_code}
															{row.item.batch_no
																? ` · Batch ${row.item.batch_no}`
																: ""}
														</Text>
														{!!row.serials && (
															<Text variant="bodySmall">
																Serials · {row.serials}
															</Text>
														)}
														{!!row.reason && (
															<Text variant="bodySmall">{row.reason}</Text>
														)}
													</View>,
													<Text
														key="quantity"
														style={{ fontVariant: ["tabular-nums"] }}
													>
														{row.quantity} {row.item.uom}
													</Text>,
												])}
										/>
										{!form.rows.some((row) => Number(row.quantity) > 0) && (
											<Text>No items added yet.</Text>
										)}
										<TextInput
											mode="outlined"
											error={
												attempted &&
												form.rows.some(
													(row) =>
														Number(row.quantity) > 0 &&
														!form.reason.trim() &&
														!row.reason.trim(),
												)
											}
											label={
												form.editing ? "Replace reasons (optional)" : "Reason"
											}
											multiline
											style={compact ? { minHeight: 128 } : undefined}
											contentStyle={compact ? { minHeight: 112, textAlignVertical: "top" } : undefined}
											maxLength={1000}
											value={form.reason}
											onChangeText={(reason) => change({ reason })}
											disabled={disabled}
										/>
										<ReturnLink
											read={read}
											field="return_warehouse"
											label="Return warehouse"
											value={form.warehouse}
											onChange={(warehouse) => change({ warehouse })}
											disabled={disabled}
											invalid={attempted && !form.warehouse}
										/>
										<ReturnLink
											read={read}
											field="delivery_method"
											label="Delivery method"
											value={form.method}
											onChange={(method) => change({ method })}
											disabled={disabled}
											invalid={attempted && !form.method}
										/>
										{context === "Customer" &&
											form.sources.map((source, index) => (
												<ReturnLink
													key={`${source.document_type}:${source.source_document}`}
													read={read}
													field="pickup_address"
													label={`Pickup address · ${source.source_document}`}
													value={source.pickup_address || ""}
													disabled={disabled}
													onChange={(pickup_address) =>
														change({
															sources: form.sources.map((value, i) =>
																i === index
																	? { ...value, pickup_address }
																	: value,
															),
														})
													}
												/>
											))}
									</>
								) : (
									!busy && (
										<Button
											disabled={!isOnline}
											onPress={() =>
												viewingName ? open(viewingName) : create()
											}
										>
											Retry
										</Button>
									)
								)}
							</KeyboardAwareFormScroll>
							<StockFooter>
								{record ? (
									<>
										{record.can_create_stock_entry && (
											<Button
												mode="contained"
												buttonColor={palette.primary}
												textColor={palette.onPrimary}
												disabled={disabled}
												loading={busy}
												onPress={() =>
													void run(async () => {
														const updated = await write<ReturnRecord>("create_stock_entry", {name:record.name,modified:record.modified});
														setRecord(updated);
														const drafts = updated.stock_entries?.filter(entry=>entry.docstatus===0) || [];
														if(drafts.length===1 && drafts[0].can_open){
														  setVisible(false); (onNavigate || onClose)?.();
														  router.push({pathname:"/stock-document",params:{kind:"entry",name:drafts[0].name,edit:"1"}});
														}
														refresh((value) => value + 1);
													})
												}
											>
												Create material transfer
											</Button>
										)}
										{record.can_edit && (
											<Button
												mode="outlined"
												disabled={disabled}
												onPress={edit}
											>
												Edit draft
											</Button>
										)}
										<StockActions
											actions={record.actions}
											disabled={disabled}
											onChoose={choose}
										/>
										{record.can_submit && (
											<Button
												mode="contained"
												buttonColor={palette.primary}
												textColor={palette.onPrimary}
												disabled={disabled}
												onPress={() => transition("submit")}
											>
												Submit request
											</Button>
										)}
									</>
								) : (
									<Button
										mode="contained"
										buttonColor={palette.primary}
										textColor={palette.onPrimary}
										style={{ flex: 1 }}
										disabled={disabled || !form}
										loading={busy}
										onPress={save}
									>
										Save
									</Button>
								)}
							</StockFooter>
						</>
					)}
				</SafeAreaView>
			</Modal>
		</StockSection>
	);
}

function RequestRow({
	row,
	disabled,
	onOpen,
}: {
	row: Row;
	disabled: boolean;
	onOpen: (name: string) => void;
}) {
	return (
		<List.Item
			title={row.name}
			description={row.status}
			disabled={disabled}
			onPress={() => onOpen(row.name)}
			right={(props) => <List.Icon {...props} icon="chevron-right" />}
		/>
	);
}
