import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { Button, Text, TextInput } from "react-native-paper";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { PosBarcodeScannerModal } from "@/features/pos/components/PosBarcodeScannerModal";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import {
	getVunaMethod,
	postVunaJsonMethod,
	isFrappeConnectionError,
} from "@/services/frappeClient";
import { Choice, code, entryPayload, Item, Line } from "./model";

const prefix = "vunapos.api.stock.";
type Cap = {
	warehouse: string;
	can_request: boolean;
	can_create_entry: boolean;
};
type Form = { choices: Choice[]; warehouses: string[]; currency: string };
type Saved = {
	name: string;
	docstatus: number;
	modified: string;
	can_submit?: boolean;
};
type Read = <T>(
	method: string,
	args?: Record<string, string>,
	signal?: AbortSignal,
) => Promise<T>;
type Write = <T>(method: string, args: Record<string, unknown>) => Promise<T>;
const message = (e: unknown) =>
	e instanceof Error ? e.message : "The stock operation failed.";

export function StockLauncher({ profile, renderTrigger }: {
	profile: string;
	renderTrigger?: (launch?: () => void) => React.ReactNode;
}) {
	const { companyUrl, sessionId } = useAppSession();
	const { isOnline } = useNetworkStatus();
	const [cap, setCap] = useState<Cap | null>(null);
	const [open, setOpen] = useState(false);
	const read: Read = useCallback(
		<T,>(method: string, args = {}, signal?: AbortSignal) =>
			getVunaMethod<T>(
				companyUrl!,
				sessionId!,
				prefix + method,
				{ ...args, pos_profile: profile },
				signal,
			),
		[companyUrl, sessionId, profile],
	);
	const write: Write = (method, args) => {
		if (!isOnline) throw Error("Reconnect to save. Your form is still here.");
		return postVunaJsonMethod(companyUrl!, sessionId!, prefix + method, {
			...args,
			pos_profile: profile,
		});
	};
	useEffect(() => {
		const ac = new AbortController();
		if (isOnline && companyUrl && sessionId && profile)
			void read<Cap>("capabilities", {}, ac.signal)
				.then((c) => {
					if (!ac.signal.aborted) setCap(c);
				})
				.catch(() => {});
		return () => ac.abort();
	}, [read, isOnline, companyUrl, sessionId, profile]);
	if (
		(!isOnline && !open) ||
		!cap ||
		!(cap.can_request || cap.can_create_entry)
	)
		return renderTrigger?.() ?? null;
	return (
		<>
			{renderTrigger ? renderTrigger(() => setOpen(true)) : <Button icon="warehouse" onPress={() => setOpen(true)}>
				Stock
			</Button>}
			{open && (
				<Editor
					cap={cap}
					read={read}
					write={write}
					close={() => setOpen(false)}
				/>
			)}
		</>
	);
}

function Picker({
	label,
	choices,
	selected,
	onSelect,
}: {
	label: string;
	choices: string[];
	selected: string;
	onSelect: (s: string) => void;
}) {
	const [open, show] = useState(false),
		[query, search] = useState("");
	return (
		<View>
			<Button
				mode="outlined"
				onPress={() => {
					show(!open);
					search("");
				}}
			>
				{label}: {selected || "Select"}
			</Button>
			{open && (
				<>
					<TextInput
						label={"Search " + label.toLowerCase()}
						value={query}
						onChangeText={search}
					/>
					{choices
						.filter((c) => c.toLowerCase().includes(query.toLowerCase()))
						.slice(0, 30)
						.map((c) => (
							<Button
								key={c}
								onPress={() => {
									onSelect(c);
									show(false);
								}}
							>
								{c}
							</Button>
						))}
				</>
			)}
		</View>
	);
}

function Items({
	title,
	warehouse,
	request,
	read,
	rows,
	update,
	other,
	manual,
	currency,
}: {
	title: string;
	warehouse: string;
	request: boolean;
	read: Read;
	rows: Line[];
	update: (v: Line[]) => void;
	other: Line[];
	manual: boolean;
	currency: string;
}) {
	const [query, search] = useState("");
	const scope = JSON.stringify([request, warehouse, query]);
	const [response, setResponse] = useState<{
		scope: string;
		rows: Item[];
		error?: string;
	} | null>(null);
	const found = response?.scope === scope ? response.rows : [];
	const error = response?.scope === scope ? response.error : "";
	const loading = Boolean(
		query.trim() && warehouse && response?.scope !== scope,
	);
	const [scanning, scan] = useState(false);
	useEffect(() => {
		const ac = new AbortController();
		const timer = setTimeout(() => {
			if (!query.trim() || !warehouse) return;
			void read<Item[]>(
				request ? "catalogue" : "stock_entry_items",
				request ? { query } : { query, warehouse },
				ac.signal,
			)
				.then((r) => {
					if (!ac.signal.aborted) setResponse({ scope, rows: r });
				})
				.catch((e) => {
					if (!ac.signal.aborted)
						setResponse({ scope, rows: [], error: message(e) });
				});
		}, 220);
		return () => {
			clearTimeout(timer);
			ac.abort();
		};
	}, [scope, query, warehouse, read, request]);
	const patch = (i: number, v: Partial<Line>) =>
		update(rows.map((r, j) => (i === j ? { ...r, ...v } : r)));
	return (
		<View style={{ gap: 8 }}>
			<Text variant="titleMedium">{title}</Text>
			{rows.map((r, i) => {
				const factor =
					r.item.uoms?.find((u) => u.uom === r.uom)?.conversion_factor ?? 1;
				const base =
					manual && r.rate
						? Number(r.rate)
						: (r.item.rate ?? r.item.valuation_rate);
				return (
					<View key={code(r.item)} style={{ gap: 4 }}>
						<Text variant="titleSmall">
							{r.item.item_name} · {code(r.item)}
						</Text>
						<TextInput
							label={"Quantity (" + r.uom + ")"}
							keyboardType="decimal-pad"
							value={r.qty}
							onChangeText={(qty) => patch(i, { qty })}
						/>
						{request && (r.item.uoms?.length ?? 0) > 1 && (
							<Picker
								label="Unit"
								choices={r.item.uoms!.map((u) => u.uom)}
								selected={r.uom}
								onSelect={(uom) => patch(i, { uom })}
							/>
						)}
						{manual && (
							<TextInput
								label="Valuation rate"
								keyboardType="decimal-pad"
								value={r.rate}
								onChangeText={(rate) => patch(i, { rate })}
							/>
						)}
						{base != null && (
							<Text>
								Rate {base * factor} · Estimated amount{" "}
								{currency || r.item.currency}{" "}
								{(Number(r.qty) * base * factor || 0).toFixed(2)}
							</Text>
						)}
						<Button onPress={() => update(rows.filter((_, j) => j !== i))}>
							Remove {code(r.item)}
						</Button>
					</View>
				);
			})}
			<TextInput
				label="Search item name or code"
				disabled={!warehouse}
				value={query}
				onChangeText={search}
			/>
			{request && (
				<Button icon="barcode-scan" onPress={() => scan(true)}>
					Scan item
				</Button>
			)}
			{scanning && (
				<PosBarcodeScannerModal
					visible
					onClose={() => scan(false)}
					onScan={async (barcode) => {
						try {
							const { item, uom } = await read<{
								item: Item;
								uom: string | null;
							}>("scan_request_item", { barcode });
							const existing = rows.find((r) => code(r.item) === code(item));
							const unit = uom || item.stock_uom;
							if (existing && existing.uom !== unit)
								return "This item is already listed in another unit. Edit its row instead.";
							update(
								existing
									? rows.map((r) =>
											r === existing
												? { ...r, qty: String(Number(r.qty) + 1) }
												: r,
										)
									: [...rows, { item, uom: unit, qty: "1", rate: "" }],
							);
							return null;
						} catch (e) {
							return message(e);
						}
					}}
				/>
			)}
			{loading ? (
				<Text>Searching…</Text>
			) : error ? (
				<Text>{error}</Text>
			) : query.trim() && !found.length ? (
				<Text>No matching stock items.</Text>
			) : null}
			{found.map((item) => (
				<Button
					key={code(item)}
					disabled={[...rows, ...other].some(
						(r) => code(r.item) === code(item),
					)}
					onPress={() => {
						update([
							...rows,
							{ item, qty: "1", uom: item.stock_uom, rate: "" },
						]);
						search("");
					}}
				>
					{item.item_name} · {code(item)}
				</Button>
			))}
		</View>
	);
}

function Editor({
	cap,
	read,
	write,
	close,
}: {
	cap: Cap;
	read: Read;
	write: Write;
	close: () => void;
}) {
	const [mode, select] = useState<"request" | "entry" | null>(null),
		[form, configure] = useState<Form | null>(null);
	const [choice, choose] = useState<Choice | null>(null),
		[source, from] = useState(cap.warehouse),
		[target, to] = useState(cap.warehouse);
	const [inputs, setInputs] = useState<Line[]>([]),
		[outputs, setOutputs] = useState<Line[]>([]);
	const [date, setDate] = useState(() => {
		const d = new Date();
		return [
			d.getFullYear(),
			String(d.getMonth() + 1).padStart(2, "0"),
			String(d.getDate()).padStart(2, "0"),
		].join("-");
	});
	const [saved, record] = useState<Saved | null>(null),
		[error, fail] = useState(""),
		[busy, wait] = useState(false),
		[uncertain, block] = useState(false);
	const lock = useRef(false),
		key = useRef<string | null>(null);
	const req = mode === "request",
		layout = choice?.layout;
	async function action(fn: () => Promise<void>) {
		if (lock.current) return;
		lock.current = true;
		wait(true);
		fail("");
		try {
			await fn();
		} catch (e) {
			fail(message(e));
		} finally {
			lock.current = false;
			wait(false);
		}
	}
	function leave() {
		if (lock.current) return;
		if (!saved && !uncertain && (inputs.length || outputs.length))
			Alert.alert("Discard stock form?", "Your unsaved items will be lost.", [
				{ text: "Keep editing" },
				{ text: "Discard", style: "destructive", onPress: close },
			]);
		else close();
	}
	function changeRows(change: () => void, hasRows: boolean) {
		if (hasRows)
			Alert.alert(
				"Replace selected items?",
				"Changing this selection clears its item rows.",
				[{ text: "Keep editing" }, { text: "Change", onPress: change }],
			);
		else change();
	}
	async function save() {
		if (req) {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
				throw Error("Enter the required date as YYYY-MM-DD.");
			const items = inputs.map((r) => ({
				item_code: code(r.item),
				qty: Number(r.qty),
				uom: r.uom,
			}));
			if (
				!items.length ||
				items.some((r) => !Number.isFinite(r.qty) || r.qty <= 0)
			)
				throw Error("Add an item and enter a positive quantity.");
			record(
				await write<Saved>("create_request", {
					items,
					required_by: date,
					request_key: (key.current ??=
						"mobile-stock-" +
						Date.now() +
						"-" +
						Math.random().toString(36).slice(2)),
				}),
			);
		} else if (choice) {
			const payload = entryPayload(choice, source, target, inputs, outputs);
			try {
				record(await write<Saved>("create_stock_entry", payload));
			} catch (e) {
				if (isFrappeConnectionError(e)) {
					block(true);
					throw Error(
						"The save was not confirmed. Check Stock Entry in Desk before creating another draft.",
					);
				}
				throw e;
			}
		}
	}
	return (
		<Sheet
			visible
			title={
				!mode ? "Stock" : req ? "Material transfer request" : "Stock entry"
			}
			description={cap.warehouse}
			onClose={leave}
		>
			{!mode ? (
				<>
					{cap.can_request && (
						<Button mode="contained" onPress={() => select("request")}>
							New material request
						</Button>
					)}
					{cap.can_create_entry && (
						<Button
							disabled={busy}
							onPress={() =>
								void action(async () => {
									configure(await read<Form>("stock_entry_form"));
									select("entry");
								})
							}
						>
							New stock entry
						</Button>
					)}
				</>
			) : saved ? (
				<>
					<Text variant="titleMedium">{saved.name}</Text>
					<Text>{saved.docstatus === 1 ? "Submitted" : "Saved as draft"}</Text>
					{!req && saved.can_submit && saved.docstatus === 0 && (
						<Button
							disabled={busy}
							onPress={() =>
								Alert.alert(
									"Submit stock entry?",
									"This will post the stock movement.",
									[
										{ text: "Cancel" },
										{
											text: "Submit",
											onPress: () =>
												void action(async () =>
													record(
														await write<Saved>("submit_stock_entry", {
															name: saved.name,
															modified: saved.modified,
														}),
													),
												),
										},
									],
								)
							}
						>
							Submit stock entry
						</Button>
					)}
					<Button disabled={busy} onPress={close}>
						Done
					</Button>
				</>
			) : (
				<View
					pointerEvents={busy || uncertain ? "none" : "auto"}
					style={{ gap: 12 }}
				>
					{req ? (
						<TextInput
							label="Required by (YYYY-MM-DD)"
							value={date}
							onChangeText={setDate}
						/>
					) : (
						form && (
							<Picker
								label="Stock entry type"
								choices={form.choices
									.filter((c) => c.layout)
									.map((c) => c.name)}
								selected={choice?.name || ""}
								onSelect={(s) =>
									s !== choice?.name &&
									changeRows(
										() => {
											choose(form.choices.find((c) => c.name === s)!);
											from(cap.warehouse);
											to(
												form.choices.find((c) => c.name === s)?.layout ===
													"transfer"
													? ""
													: cap.warehouse,
											);
											setInputs([]);
											setOutputs([]);
										},
										Boolean(inputs.length || outputs.length),
									)
								}
							/>
						)
					)}
					{layout && form && (
						<>
							{layout !== "receipt" && (
								<Picker
									label="Source warehouse"
									choices={
										layout === "issue" || (target && target !== cap.warehouse)
											? [cap.warehouse]
											: form.warehouses
									}
									selected={source}
									onSelect={(s) =>
										s !== source &&
										changeRows(() => {
											from(s);
											setInputs([]);
										}, Boolean(inputs.length))
									}
								/>
							)}
							{layout !== "issue" && (
								<Picker
									label="Target warehouse"
									choices={(layout === "receipt" || source !== cap.warehouse
										? [cap.warehouse]
										: form.warehouses
									).filter((w) => layout !== "transfer" || w !== source)}
									selected={target}
									onSelect={(s) =>
										s !== target &&
										changeRows(
											() => {
												to(s);
												setOutputs([]);
												if (layout === "receipt") setInputs([]);
											},
											Boolean(
												outputs.length ||
												(layout === "receipt" && inputs.length),
											),
										)
									}
								/>
							)}
						</>
					)}
					{(req || layout) && (
						<Items
							title={layout === "conversion" ? "Items consumed" : "Items"}
							warehouse={
								req ? cap.warehouse : layout === "receipt" ? target : source
							}
							request={req}
							read={read}
							rows={inputs}
							update={setInputs}
							other={outputs}
							manual={layout === "receipt"}
							currency={form?.currency || ""}
						/>
					)}
					{layout === "conversion" && (
						<Items
							title="Items produced"
							warehouse={target}
							request={false}
							read={read}
							rows={outputs}
							update={setOutputs}
							other={inputs}
							manual={choice?.purpose === "Repack" && outputs.length > 1}
							currency={form?.currency || ""}
						/>
					)}
					{(req || layout) && (
						<Button
							mode="contained"
							loading={busy}
							disabled={busy || uncertain || !inputs.length}
							onPress={() => void action(save)}
						>
							{req ? "Send transfer request" : "Save draft"}
						</Button>
					)}
				</View>
			)}
			{error && <Text accessibilityRole="alert">{error}</Text>}
		</Sheet>
	);
}
