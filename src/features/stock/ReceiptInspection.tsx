import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, BackHandler, View, type TextInput as NativeInput } from "react-native";
import { inspectionInputErrors } from "./inspectionValidation";
import {
	ActivityIndicator,
	Button,
	Checkbox,
	IconButton,
	List,
	SegmentedButtons,
	Text,
	TextInput,
} from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing } from "@/theme/tokens";
import type { useStockAccess } from "./StockLauncher";

type Reading = {
	specification: string;
	numeric: number;
	manual_inspection: number;
	values: string[];
	reading_value?: string;
	min_value?: number;
	max_value?: number;
	value?: string;
	formula_based_criteria?: number;
	acceptance_formula?: string;
	status: string;
	additional?: boolean;
};
type Inspection = {
	name: string | null;
	modified: string | null;
	docstatus: number;
	item_name: string;
	template?: string;
	sample_size: number | string;
	remarks: string;
	manual_inspection: boolean;
	status: string;
	readings: Reading[];
	can_write: boolean;
	can_submit: boolean;
	workflow?: {
		state: string;
		actions: { action: string; next_state: string }[];
	};
};
type Access = Pick<ReturnType<typeof useStockAccess>, "read" | "write">;
type Props = Access & {
	source: string;
	receipt: string;
	row: string;
	online: boolean;
	close: () => void;
};
const message = (e: unknown) =>
	e instanceof Error ? e.message : "Unable to reach the server. Try again.";
function Result({
	value,
	change,
}: {
	value: string;
	change: (v: string) => void;
}) {
	return (
		<SegmentedButtons
			value={value}
			onValueChange={change}
			buttons={["Accepted", "Rejected"].map((v) => ({ value: v, label: v }))}
		/>
	);
}
function Choices({
	kind,
	context,
	read,
	choose,
	disabled,
	exclude,
}: {
	kind: "templates" | "parameters";
	context: Record<string, string>;
	read: Access["read"];
	choose: (s: string) => void;
	disabled: boolean;
	exclude: string[];
}) {
	const [query, setQuery] = useState("");
	const [attempt, retry] = useState(0);
	const [choices, setChoices] = useState<{ name: string }[]>();
	const [error, report] = useState("");
	useEffect(() => {
		const ac = new AbortController();
		const timeout = setTimeout(() => {
			void read<{ name: string }[]>(
				"inspection_" + kind,
				{ ...context, query },
				ac.signal,
			)
				.then((list) => {
					if (!ac.signal.aborted) setChoices(list);
				})
				.catch((e) => {
					if (!ac.signal.aborted) report(message(e));
				});
		}, 200);
		return () => {
			clearTimeout(timeout);
			ac.abort();
		};
	}, [context, kind, read, query, attempt]);
	const available = choices?.filter((c) => !exclude.includes(c.name));
	return (
		<View>
			<TextInput
				mode="outlined"
				dense
				label={"Search " + kind}
				value={query}
				onChangeText={(v) => {
					if (v !== query) {
						setChoices(undefined);
						report("");
						setQuery(v);
					}
				}}
				disabled={disabled}
			/>
			{error ? (
				<>
					<Text accessibilityRole="alert">{error}</Text>
					<Button
						onPress={() => {
							report("");
							retry((n) => n + 1);
						}}
					>
						Retry search
					</Button>
				</>
			) : !available ? (
				<ActivityIndicator />
			) : !available.length ? (
				<Text>No matching {kind}.</Text>
			) : (
				available.map((c) => (
					<List.Item
						key={c.name}
						title={c.name}
						disabled={disabled}
						onPress={() => choose(c.name)}
					/>
				))
			)}
		</View>
	);
}
export function ReceiptInspection({
	source,
	receipt,
	row,
	online,
	read,
	write,
	close,
}: Props) {
	const { palette } = useAppearance();
	const context = useMemo(
		() => ({ stock_entry: source, receipt, row_name: row }),
		[source, receipt, row],
	);
	const [doc, setDoc] = useState<Inspection>();
	const [attempted, setAttempted] = useState(false);
	const sampleInput = useRef<NativeInput>(null);
	const readingInputs = useRef<Record<number, NativeInput | null>>({});
	const fieldErrors = doc ? inspectionInputErrors(doc) : null;
	const [dirty, setDirty] = useState(false),
		[busy, setBusy] = useState(false),
		[error, report] = useState("");
	const [picker, pick] = useState<"templates" | "parameters" | null>(null);
	const [attempt, retry] = useState(0);
	const lock = useRef(false);
	// Reconnection must not replace unsaved readings.
	const loaded = !!doc;
	useEffect(() => {
		if (!online || loaded) return;
		const ac = new AbortController();
		void read<Inspection>("inspection_details", context, ac.signal)
			.then((d) => {
				if (!ac.signal.aborted) {
					report("");
					setDoc(d);
				}
			})
			.catch((e) => {
				if (!ac.signal.aborted) report(message(e));
			});
		return () => ac.abort();
	}, [read, context, online, loaded, attempt]);
	const back = useCallback(() => {
		if (lock.current) return;
		if (dirty)
			Alert.alert(
				"Discard unsaved readings?",
				"The last saved inspection will not change.",
				[
					{ text: "Keep editing", style: "cancel" },
					{ text: "Discard", style: "destructive", onPress: close },
				],
			);
		else close();
	}, [dirty, close]);
	useEffect(() => {
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			back();
			return true;
		});
		return () => sub.remove();
	}, [back]);
	const editable = !!doc?.can_write && doc.docstatus === 0 && online && !busy;
	function edit(update: Partial<Inspection>) {
		if (!editable) return;
		setDoc((d) => d && { ...d, ...update });
		setDirty(true);
		report("");
	}
	function reading(index: number, update: Partial<Reading>) {
		if (doc)
			edit({
				readings: doc.readings.map((r, i) =>
					i === index ? { ...r, ...update } : r,
				),
			});
	}
	async function run(fn: () => Promise<void>) {
		if (lock.current || !online) return;
		lock.current = true;
		setBusy(true);
		report("");
		try {
			await fn();
		} catch (e) {
			report(message(e));
		} finally {
			lock.current = false;
			setBusy(false);
		}
	}
	function choose(name: string) {
		if (!doc || !editable) return;
		if (picker === "parameters") {
			edit({
				readings: [
					...doc.readings,
					{
						specification: name,
						numeric: 0,
						manual_inspection: 1,
						values: Array(10).fill(""),
						status: "Rejected",
						additional: true,
					},
				],
			});
			pick(null);
			return;
		}
		const replace = () =>
			void run(async () => {
				const next = await read<Inspection>("inspection_template_details", {
					...context,
					template: name,
				});
				setDoc({
					...doc,
					template: next.template,
					readings: next.readings,
					status: "Rejected",
				});
				setDirty(true);
				pick(null);
			});
		if (doc.readings.length)
			Alert.alert(
				"Replace current checks?",
				"The new template replaces their readings when you save.",
				[
					{ text: "Cancel", style: "cancel" },
					{ text: "Replace", onPress: replace },
				],
			);
		else replace();
	}
	function persist(submit = false, action?: string) {
		if (!doc) return;
		setAttempted(true);
		const errors = inspectionInputErrors(doc);
		if (!action && (errors.sample || errors.readings.some(Boolean))) {
			if (errors.sample) sampleInput.current?.focus();
			else readingInputs.current[errors.readings.findIndex(Boolean)]?.focus();
			return;
		}
		const apply = () =>
			void run(async () => {
				const saved = await write<Inspection>("save_inspection", {
					...context,
					payload: {
						...doc,
						sample_size: Number(doc.sample_size),
						submit,
						...(action ? { action } : {}),
					},
				});
				setDoc(saved);
				setDirty(false);
				pick(null);
			});
		if (submit || action)
			Alert.alert(
				(action || "Submit inspection") + "?",
				doc.name + " · " + doc.status,
				[
					{ text: "Cancel", style: "cancel" },
					{ text: "Confirm", onPress: apply },
				],
			);
		else apply();
	}
	return (
		<SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
			<View style={{ flexDirection: "row", alignItems: "center" }}>
				<IconButton
					icon="arrow-left"
					accessibilityLabel="Back to receipt"
					onPress={back}
					disabled={busy}
				/>
				<View>
					<Text accessibilityRole="header" variant="titleMedium">
						Quality inspection
					</Text>
					<Text variant="bodySmall">{receipt}</Text>
				</View>
			</View>
			<KeyboardAwareFormScroll
				contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
			>
				{!online && (
					<Text>
						Reconnect to save or submit. Your readings are still here.
					</Text>
				)}
				{doc ? (
					<>
						<Text variant="titleMedium">{doc.item_name}</Text>
						<Text>
							{[
								doc.name,
								doc.docstatus === 1
									? "Submitted"
									: doc.workflow?.state || "Draft",
								dirty ? "Unsaved changes" : doc.status,
							]
								.filter(Boolean)
								.join(" · ")}
						</Text>
						{editable ? (
							<Button
								mode="outlined"
								onPress={() =>
									pick(picker === "templates" ? null : "templates")
								}
							>
								{doc.template || "Choose template"}
							</Button>
						) : (
							!!doc.template && <Text>{doc.template}</Text>
						)}
						{picker === "templates" && editable && (
							<Choices
								kind={picker}
								read={read}
								context={context}
								choose={choose}
								exclude={doc.template ? [doc.template] : []}
								disabled={busy}
							/>
						)}
						<TextInput
							mode="outlined"
							label="Sample size *"
							ref={sampleInput}
							error={attempted && !!fieldErrors?.sample}
							keyboardType="decimal-pad"
							disabled={!editable}
							value={String(doc.sample_size)}
							onChangeText={(v) => edit({ sample_size: v })}
						/>
						{attempted && fieldErrors?.sample && <Text accessibilityRole="alert" style={{color:palette.error}}>{fieldErrors.sample}</Text>}
						{doc.readings.map((r, i) => (
							<View
								key={r.specification}
								style={{ gap: 4, paddingVertical: spacing.xs }}
							>
								<Text variant="titleSmall">{r.specification}</Text>
								{!!r.formula_based_criteria ? (
									<Text>{r.acceptance_formula}</Text>
								) : (
									!r.manual_inspection && (
										<Text>
											{r.numeric
												? "Expected: " + r.min_value + " – " + r.max_value
												: "Expected: " + (r.value || "—")}
										</Text>
									)
								)}
								{r.numeric ? (
									r.values
										.slice(
											0,
											Math.max(
												1,
												r.values.reduce((last, v, j) => (v ? j + 1 : last), 0) +
													(editable ? 1 : 0),
											),
										)
										.map((v, j) => (
											<TextInput
												dense
												mode="outlined"
												key={j}
												ref={j === 0 ? (input: NativeInput | null) => { readingInputs.current[i] = input; } : undefined}
												error={attempted && j === 0 && !!fieldErrors?.readings[i]}
												accessibilityLabel={
													r.specification + " reading " + (j + 1)
												}
												label={"Reading " + (j + 1)}
												value={v || ""}
												disabled={!editable}
												onChangeText={(s) =>
													reading(i, {
														values: r.values.map((old, k) =>
															k === j ? s : old,
														),
													})
												}
											/>
										))
								) : (
									<TextInput
										dense
										mode="outlined"
										label="Observed value"
										ref={(input: NativeInput | null) => { readingInputs.current[i] = input; }}
										error={attempted && !!fieldErrors?.readings[i]}
										disabled={!editable}
										value={r.reading_value || ""}
										onChangeText={(v) => reading(i, { reading_value: v })}
									/>
								)}
								{attempted && fieldErrors?.readings[i] && <Text accessibilityRole="alert" style={{color:palette.error}}>{fieldErrors.readings[i]}</Text>}
								{r.manual_inspection && editable ? (
									<Result
										value={r.status}
										change={(status) => reading(i, { status })}
									/>
								) : (
									<Text>
										{dirty && !r.manual_inspection
											? "Calculated on save"
											: r.status}
									</Text>
								)}
								{r.additional && editable && (
									<Button
										onPress={() =>
											edit({ readings: doc.readings.filter((_, j) => j !== i) })
										}
									>
										Remove check
									</Button>
								)}
							</View>
						))}
						{editable && (
							<Button
								onPress={() =>
									pick(picker === "parameters" ? null : "parameters")
								}
							>
								Add manual check
							</Button>
						)}
						{picker === "parameters" && editable && (
							<Choices
								kind={picker}
								read={read}
								context={context}
								choose={choose}
								exclude={doc.readings.map((r) => r.specification)}
								disabled={busy}
							/>
						)}
						{doc.readings.length > 0 && (
							<Checkbox.Item
								label="Set overall result manually"
								disabled={!editable}
								status={doc.manual_inspection ? "checked" : "unchecked"}
								onPress={() =>
									edit({
										manual_inspection: !doc.manual_inspection,
										status: "Rejected",
									})
								}
							/>
						)}
						{editable && (doc.manual_inspection || !doc.readings.length) && (
							<Result
								value={doc.status}
								change={(status) => edit({ status })}
							/>
						)}
						<TextInput
							mode="outlined"
							multiline
							label="Remarks"
							value={doc.remarks}
							disabled={!editable}
							onChangeText={(remarks) => edit({ remarks })}
						/>
						{doc.docstatus === 0 && (!doc.name || dirty)
							? doc.can_write && (
									<Button
										mode="contained"
										disabled={!editable || !(Number(doc.sample_size) > 0)}
										onPress={() => persist()}
									>
										Save
									</Button>
								)
							: doc.docstatus === 0 &&
								(doc.workflow
									? doc.workflow.actions.map((a) => (
											<Button
												key={a.action}
												disabled={busy || !online}
												onPress={() => persist(false, a.action)}
											>
												{a.action}
											</Button>
										))
									: doc.can_write &&
										doc.can_submit && (
											<Button
												mode="contained"
												disabled={busy || !online}
												onPress={() => persist(true)}
											>
												Submit inspection
											</Button>
										))}
					</>
				) : (
					online && !error && <ActivityIndicator />
				)}
				{!!error && (
					<>
						<Text accessibilityRole="alert">{error}</Text>
						{!doc && (
							<Button
								onPress={() => {
									report("");
									retry((n) => n + 1);
								}}
							>
								Retry
							</Button>
						)}
					</>
				)}
			</KeyboardAwareFormScroll>
		</SafeAreaView>
	);
}
