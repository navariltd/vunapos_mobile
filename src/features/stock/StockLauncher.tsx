import { createContext, useContext, type PropsWithChildren, useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, BackHandler, ScrollView, View } from "react-native";
import type { TextInput as NativeInput } from "react-native";
import { ActivityIndicator, Button, IconButton, List, Text, TextInput } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing } from "@/theme/tokens";
import { PosBarcodeScannerModal } from "@/features/pos/components/PosBarcodeScannerModal";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import {
	getVunaMethod,
	postVunaJsonMethod,
	isFrappeConnectionError,
} from "@/services/frappeClient";
import { Choice, code, entryPayload, Item, Line } from "./model";
import { StockItemRow } from "./StockItemRow";
import type { Draft, Form } from "./stockDraft";

const prefix = "vunapos.api.stock.";
type Cap = {
	can_receive?: boolean;
	warehouse: string;
	can_request: boolean;
	can_create_entry: boolean;
	can_view_entries?: boolean;
	can_view_requests?: boolean;
};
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

function useLocalStockAccess(profile: string, revision?:string, warehouse?:string) {
	const { companyUrl, sessionId } = useAppSession();
	const { isOnline } = useNetworkStatus();
	const [result, setResult] = useState<{scope:string;cap:Cap} | null>(null);
 const scope=JSON.stringify([companyUrl,sessionId,profile,warehouse]);
 const cap=result?.scope===scope ? result.cap : null;
	const [error, fail] = useState("");
	const [version, reload] = useState(0);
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
					if (!ac.signal.aborted) { setResult({scope,cap:c}); fail(""); }
				})
				.catch(e => { if (!ac.signal.aborted) { if (!isFrappeConnectionError(e)) setResult(null); fail(message(e)); } });
		return () => ac.abort();
	}, [read, isOnline, companyUrl, sessionId, profile, version, scope, revision]);
	return {cap, read, write, isOnline, error, retry:()=>reload(n=>n+1)};
}

const AccessContext = createContext<{profile:string; access:ReturnType<typeof useLocalStockAccess>} | null>(null);
export function StockAccessProvider({profile,revision,warehouse,children}: PropsWithChildren<{profile:string;revision:string;warehouse?:string}>) {
  const access=useLocalStockAccess(profile,revision,warehouse);
  const retry=useRef(access.retry);
  useEffect(()=>{retry.current=access.retry;},[access.retry]);
  useEffect(()=>{
    if(!profile) return;
    const subscription=AppState.addEventListener("change",state=>{if(state==="active")retry.current();});
    return ()=>subscription.remove();
  },[profile]);
  return <AccessContext.Provider value={{profile,access}}>{children}</AccessContext.Provider>;
}
export function useSharedStockAccess(){return useContext(AccessContext);}
export function useStockAccess(profile:string) {
  const shared=useContext(AccessContext);
  const local=useLocalStockAccess(shared?.profile === profile ? "" : profile);
  return shared?.profile===profile ? shared.access : local;
}
export function hasStockAccess(cap:Cap|null) {
  return Boolean(cap && (cap.can_receive || cap.can_request || cap.can_create_entry || cap.can_view_entries || cap.can_view_requests));
}

type Kind = "request" | "entry";
export type StockHistoryNav = {
	open:(kind:Kind|"transit",name:string)=>void;
	restore:()=>string|null;
	remember:(tab:string)=>void;
};
export function StockWorkspace({profile, close, mode, onNew, history, focused=true, embedded=false}:{embedded?:boolean;profile:string;close:()=>void;mode?:Kind;onNew?:(kind:Kind)=>void;history?:StockHistoryNav;focused?:boolean}) {
	const {cap,read,write,isOnline,error,retry} = useStockAccess(profile);
	const {palette} = useAppearance();
	const [choosing, choose] = useState(false);
	const open = (kind:Kind) => { choose(false); onNew?.(kind); };
	const permitted = cap && (mode === "entry" ? cap.can_create_entry : mode === "request" ? cap.can_request : cap.can_receive || cap.can_request || cap.can_create_entry || cap.can_view_entries || cap.can_view_requests);
	return <SafeAreaView edges={embedded ? [] : undefined} style={{flex:1,backgroundColor:palette.background}}>
		{cap && permitted ? mode ? <Editor mode={mode} cap={cap} read={read} write={write} close={close}/> : <>
			<View style={{flexDirection:"row",alignItems:"center",paddingRight:spacing.md,paddingVertical:spacing.sm,borderBottomWidth:1,borderColor:palette.borderSubtle}}>
				<IconButton accessibilityLabel="Back to POS" icon="arrow-left" onPress={close}/>
				<View style={{flex:1}}><Text accessibilityRole="header" variant="titleLarge">Stock</Text><Text variant="bodySmall">{cap.warehouse}</Text></View>
				{(cap.can_create_entry || cap.can_request) && <Button mode="contained" icon="plus" onPress={()=>choose(true)}>New</Button>}
			</View>
			<KeyboardAwareFormScroll contentContainerStyle={{padding:spacing.md,gap:spacing.md}}>
				{cap.can_receive || cap.can_view_entries || cap.can_view_requests ? <StockHistory nav={history} read={read} cap={cap} focused={focused}/> : <Text>No stock history is available with your permissions.</Text>}
			</KeyboardAwareFormScroll>
			{choosing && <Sheet visible title="New stock document" onClose={()=>choose(false)}>
				{cap.can_request && <List.Item title="Material request" onPress={()=>open("request")}/>}
				{cap.can_create_entry && <List.Item title="Stock entry" onPress={()=>open("entry")}/>}
			</Sheet>}
		</> :
			<View style={{padding:spacing.md,gap:spacing.sm}}>
				<Button icon="arrow-left" onPress={close}>Back to POS</Button>
				<Text variant="headlineSmall">Stock</Text>
				{!isOnline ? <Text>Reconnect to open Stock.</Text> : error ? <><Text>{error}</Text><Button onPress={retry}>Retry</Button></> :
					cap ? <Text>No stock actions are available for this profile.</Text> : <ActivityIndicator/>}
			</View>}
	</SafeAreaView>;
}

type RecentRow = {name:string; posting_date?:string; transaction_date?:string; stock_entry_type?:string; display_status?:string;receipt_status?:string};
function StockHistory({cap,read,focused,nav}:{cap:Cap;read:Read;focused:boolean;nav?:StockHistoryNav}) {
	const [tab,setTab] = useState(()=>nav?.restore() ?? "");
	const [savedKind,status] = tab.split(":");
	const kinds = [cap.can_view_entries && "entries",cap.can_view_requests && "requests",cap.can_receive && "transit"].filter(Boolean);
	const kind = kinds.includes(savedKind) ? savedKind : kinds[0];
	const submitted = kind===savedKind && status==="submitted";
	function select(k:string,s:boolean) {
		const value=k+":"+(s?"submitted":"draft");
		setTab(value);setPage(0);nav?.remember(value);
	}
	const [version,retry] = useState(0);
	const [page,setPage] = useState(0);
	const [result,setResult] = useState<{key:string;rows:RecentRow[];error?:string}>();
	const key = JSON.stringify([kind,submitted,version,page]);
	useEffect(()=>{
		const ac=new AbortController();
		if (!focused) return;
		void read<RecentRow[]>(kind==="transit"?"list_transit":kind==="entries"?"pos_stock_entries":"list_requests",{...(kind==="transit"?{}:{docstatus:submitted?"1":"0"}),start:String(page*20)},ac.signal)
			.then(rows=>{if(!ac.signal.aborted) setResult({key,rows});})
			.catch(e=>{if(!ac.signal.aborted) setResult({key,rows:[],error:message(e)});});
		return ()=>ac.abort();
	},[key,kind,read,submitted,page,focused]);
	return <View style={{gap:spacing.sm}}>
		<Text variant="titleMedium">Stock history</Text>
		<View style={{flexDirection:"row",flexWrap:"wrap"}}>
			{cap.can_view_entries && <Button mode={kind==="entries"?"contained-tonal":"text"} onPress={()=>select("entries",submitted)}>Stock entries</Button>}
			{cap.can_view_requests && <Button mode={kind==="requests"?"contained-tonal":"text"} onPress={()=>select("requests",submitted)}>Material requests</Button>}
			{cap.can_receive && <Button mode={kind==="transit"?"contained-tonal":"text"} onPress={()=>select("transit",false)}>Incoming transfers</Button>}
		</View>
		{kind && kind!=="transit" && <View style={{flexDirection:"row"}}>
			{[false,true].map(v=><Button key={String(v)} mode={submitted===v?"outlined":"text"} onPress={()=>select(kind,v)}>{v?"Submitted":"Drafts"}</Button>)}
		</View>}
		{result?.key!==key ? <ActivityIndicator/> : result.error ? <><Text>{result.error}</Text><Button onPress={()=>retry(n=>n+1)}>Retry</Button></> :
			result.rows.length ? result.rows.slice(0,20).map(r=><List.Item key={r.name} title={r.name} description={[r.receipt_status || r.stock_entry_type || r.display_status,r.posting_date || r.transaction_date].filter(Boolean).join(" · ")}
				onPress={()=>nav?.open(kind==="transit"?"transit":kind==="entries"?"entry":"request",r.name)} right={p=><List.Icon {...p} icon="chevron-right"/>}/>) :
			<Text>No {kind==="transit"?"incoming transfers":submitted?"submitted documents":"drafts"} for this warehouse.</Text>}
		<View style={{flexDirection:"row",justifyContent:"space-between"}}>
			{page>0 && <Button onPress={()=>setPage(page-1)}>Previous</Button>}
			{result?.key===key && result.rows.length>20 && <Button onPress={()=>setPage(page+1)}>Next</Button>}
		</View>
	</View>;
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
	active, activate,
	title,
	warehouse,
	request,
	inward = false,
	read,
	rows,
	update,
	other,
	manual,
	currency,
}: {
	active: string | null; activate: (key:string|null)=>void;
	title: string;
	warehouse: string;
	request: boolean;
	inward?: boolean;
	read: Read;
	rows: Line[];
	update: React.Dispatch<React.SetStateAction<Line[]>>;
	other: Line[];
	manual: boolean;
	currency: string;
}) {
	const [query, search] = useState("");
	const [open, setOpen] = useState(false);
	const input = useRef<NativeInput>(null);
	const {palette} = useAppearance();
	const scope = JSON.stringify([request, warehouse, query]);
	const [response, setResponse] = useState<{
		scope: string;
		rows: Item[];
		error?: string;
	} | null>(null);
	const found = response?.scope === scope ? response.rows : [];
	const error = response?.scope === scope ? response.error : "";
	const loading = Boolean(
		open && warehouse && response?.scope !== scope,
	);
	const [scanning, scan] = useState(false);
	useEffect(() => {
		const ac = new AbortController();
		const timer = setTimeout(() => {
			if (!open || !warehouse) return;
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
		}, query.trim() ? 220 : 0);
		return () => {
			clearTimeout(timer);
			ac.abort();
		};
	}, [open, scope, query, warehouse, read, request]);
	const patch = (i: number, v: Partial<Line>) =>
		update(current => current.map(r => code(r.item) === code(rows[i].item) ? { ...r, ...v } : r));
	return (
		<View style={{ gap: 8 }}>
			<Text variant="titleMedium">{title}</Text>
			{rows.map((r,i)=><StockItemRow key={code(r.item)} row={r} currency={currency} manual={manual}
				expanded={active===code(r.item)} toggle={()=>activate(active===code(r.item)?null:code(r.item))}
				request={request} inward={inward} warehouse={warehouse} change={v=>patch(i,v)}
				remove={()=>update(current=>current.filter(line=>code(line.item)!==code(r.item)))}/>)}
			<TextInput
				label="Search item name or code"
				ref={input}
				onFocus={()=>{activate(null);setOpen(true)}}
				onBlur={()=>setOpen(false)}
				disabled={!warehouse}
				value={query}
				onChangeText={text=>{search(text);setOpen(true)}}
			/>
			{open && warehouse ? <View style={{borderWidth:1,borderColor:palette.borderSubtle,borderRadius:8,backgroundColor:palette.surface}}>
				{loading || error || !found.length ? <Text style={{padding:spacing.md}}>
					{loading ? "Loading items…" : error || (query.trim() ? "No matching stock items." : "No eligible stock items.")}
				</Text> : <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="always" style={{maxHeight:216}}>
					{found.map(item=><List.Item key={code(item)} title={item.item_name || code(item)} description={code(item)}
						accessibilityLabel={item.item_name+" · "+code(item)}
						disabled={[...rows,...other].some(r=>code(r.item)===code(item))}
						onPress={()=>{
							update([...rows,{item,qty:"1",uom:item.stock_uom,rate:""}]);
							activate(code(item));
							setOpen(false); search(""); input.current?.blur();
						}}/>)}
				</ScrollView>}
			</View> : null}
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
							activate(code(item));
							return null;
						} catch (e) {
							return message(e);
						}
					}}
				/>
			)}
		</View>
	);
}

export function Editor({
	draft,
	mode,
	cap,
	read,
	write,
	close,
}: {
	draft?:Draft;
	mode: Kind;
	cap: Cap;
	read: Read;
	write: Write;
	close: () => void;
}) {
	const [form, configure] = useState<Form | null>(draft?.form ?? null);
	const [attempt,retry] = useState(0);
	const [choice, choose] = useState<Choice | null>(draft?.choice ?? null),
		[source, from] = useState(draft?.source ?? cap.warehouse),
		[target, to] = useState(draft?.target ?? cap.warehouse);
	const [notes,setNotes] = useState(draft?.notes ?? "");
	const itemRead:Read=useCallback((method,args,signal)=>read(method,draft && method==="stock_entry_items"?{...args,name:draft.name}:args,signal),[draft,read]);
	const [active, activate] = useState<string|null>(null);
	const [inputs, setInputs] = useState<Line[]>(draft?.inputs ?? []),
		[outputs, setOutputs] = useState<Line[]>(draft?.outputs ?? []);
	const [date, setDate] = useState(() => {
		if(draft?.date)return draft.date;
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
	const {palette} = useAppearance();
	const backToStock = close;
	useEffect(()=>{
		if (mode !== "entry" || draft) return;
		const ac = new AbortController();
		void read<Form>("stock_entry_form",{},ac.signal)
			.then(value=>{if (!ac.signal.aborted) configure(value)})
			.catch(e=>{if (!ac.signal.aborted) fail(message(e))});
		return ()=>ac.abort();
	},[mode,read,attempt,draft]);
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
		if (!mode) { close(); return; }
		if (!saved && !uncertain && (inputs.length || outputs.length || choice))
			Alert.alert("Discard stock form?", "Your unsaved items will be lost.", [
				{ text: "Keep editing" },
				{ text: "Discard", style: "destructive", onPress: backToStock },
			]);
		else backToStock();
	}
	useEffect(() => {
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			if (!mode && !busy) return false;
			leave(); return true;
		});
		return () => sub.remove();
	});
	function changeRows(change: () => void, hasRows: boolean) {
		if (hasRows)
			Alert.alert(
				"Replace selected items?",
				"Changing this selection clears its item rows.",
				[{ text: "Keep editing" }, { text: "Change", onPress: change }],
			);
		else change();
	}
	async function save(hold=false) {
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
					...(draft ? {draft_name:draft.name,draft_modified:draft.modified,notes,hold} : {}),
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
				record(await write<Saved>(draft?"update_stock_entry":"create_stock_entry", draft?
					{...payload,name:draft.name,modified:draft.modified,values:notes || draft.notes?{remarks:notes}:{}}:payload));
			} catch (e) {
				if (isFrappeConnectionError(e)) {
					block(true);
					throw Error(
						"The save was not confirmed. Reopen the stock document to check its current state.",
					);
				}
				throw e;
			}
		}
	}
	return (
		<View style={{flex:1}}>
			<View style={{flexDirection:"row",alignItems:"center",backgroundColor:palette.surface,borderBottomWidth:1,borderColor:palette.borderSubtle,paddingVertical:spacing.sm}}>
				<IconButton icon="arrow-left" accessibilityLabel={mode ? "Back to stock" : "Back to POS"} onPress={leave} disabled={busy}/>
				<View style={{flex:1,paddingRight:spacing.md}}>
					<Text accessibilityRole="header" variant="titleLarge">{draft?"Edit "+draft.name:req ? "Material request" : "Stock entry"}</Text>
					<Text variant="bodySmall" style={{color:palette.onSurfaceMuted}}>{cap.warehouse}</Text>
				</View>
			</View>
			<KeyboardAwareFormScroll key={mode ?? "home"} style={{flex:1}} contentContainerStyle={{padding:spacing.md,gap:spacing.md}}>
			{mode==="entry" && !form && (error ? <Button onPress={()=>{fail("");retry(n=>n+1)}}>Retry</Button> : <ActivityIndicator/>)}
			{saved ? (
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
					<Button disabled={busy} onPress={backToStock}>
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
							active={active} activate={activate}
							warehouse={
								req ? cap.warehouse : layout === "receipt" ? target : source
							}
							request={req}
							inward={layout === "receipt"}
							read={itemRead}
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
							active={active} activate={activate}
							warehouse={target}
							request={false}
							inward
							read={itemRead}
							rows={outputs}
							update={setOutputs}
							other={inputs}
							manual={choice?.purpose === "Repack" && outputs.length > 1}
							currency={form?.currency || ""}
						/>
					)}
					{draft && <TextInput label={req?"Notes":"Remarks"} value={notes} onChangeText={setNotes} multiline/>}
				</View>
			)}
			{error && <Text accessibilityRole="alert">{error}</Text>}
			</KeyboardAwareFormScroll>
			{!saved && mode && (req || layout) && (
					<View style={{padding:spacing.md,backgroundColor:palette.surface,borderTopWidth:1,borderColor:palette.borderSubtle}}>
						{req && draft && <Button disabled={busy || !inputs.length} onPress={()=>void action(()=>save(true))}>Save and hold</Button>}
						<Button
							mode="contained"
							loading={busy}
							disabled={busy || uncertain || !inputs.length}
							onPress={() => {
								if(req && draft?.submitRequest) Alert.alert("Submit "+draft.name+"?","This saves your changes and submits the material request.",[
									{text:"Cancel",style:"cancel"},{text:"Submit",onPress:()=>void action(save)}]);
								else void action(save);
							}}
						>
							{draft ? (req && draft.submitRequest?"Save and submit":"Save") : req ? "Send transfer request" : "Save draft"}
						</Button>
					</View>
			)}
		</View>
	);
}
