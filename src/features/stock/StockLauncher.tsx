import { StockHistory } from "./StockTransactionList";
import { StockDocumentScreen } from "./StockDocumentScreen";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { createContext, useContext, type PropsWithChildren, useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, BackHandler, useWindowDimensions, View, type TextInput as NativeTextInput } from "react-native";
import { ActivityIndicator, Button, IconButton, Menu, Text, TextInput } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { useValidationScroll } from "@/components/forms/useValidationScroll";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing } from "@/theme/tokens";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import {
	getVunaMethod,
	postVunaJsonMethod,
	isFrappeConnectionError,
} from "@/services/frappeClient";
import { Choice, code, entryPayload, Line, StockItemValidationError } from "./model";
import { StockItemSelector } from "./StockItemSelector";
import type { Draft, Form } from "./stockDraft";

const prefix = "vunapos.api.stock.";
export type Cap = {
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
export type Read = <T>(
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
	const palette = useSellingPalette();
	const { width } = useWindowDimensions();
	const [choosing, choose] = useState(false);
	const open = (kind:Kind) => { choose(false); onNew?.(kind); };
	const permitted = cap && (mode === "entry" ? cap.can_create_entry : mode === "request" ? cap.can_request : cap.can_receive || cap.can_request || cap.can_create_entry || cap.can_view_entries || cap.can_view_requests);
	return <SafeAreaView edges={embedded ? [] : undefined} style={{flex:1,backgroundColor:palette.background}}>
		{cap && permitted ? mode ? <Editor profile={profile} mode={mode} cap={cap} read={read} write={write} close={close}/> : <>
            <View style={{flexDirection:"row",alignItems:"center",gap:12,padding:16,backgroundColor:palette.surface}}>
                <View style={{flex:1,minWidth:0}}><Text accessibilityRole="header" variant="titleMedium">Stock Transactions</Text><Text variant="bodySmall" style={{color:palette.onSurfaceMuted}}>{cap.warehouse}</Text></View>
                {width >= 768 ? <View style={{flexDirection:"row",gap:8}}>
                    {cap.can_create_entry && <Button mode="contained" icon="plus" buttonColor={palette.primary} textColor={palette.onPrimary} onPress={()=>open("entry")}>New stock entry</Button>}
                    {cap.can_request && <Button mode="outlined" icon="plus" onPress={()=>open("request")}>New material request</Button>}
                </View> : (cap.can_create_entry || cap.can_request) && <Menu visible={choosing} onDismiss={()=>choose(false)} anchor={<Button mode="contained" icon="plus" buttonColor={palette.primary} textColor={palette.onPrimary} onPress={()=>choose(true)}>New</Button>}>
                    {cap.can_create_entry && <Menu.Item title="Stock entry" onPress={()=>open("entry")}/>}
                    {cap.can_request && <Menu.Item title="Material request" onPress={()=>open("request")}/>}
                </Menu>}
            </View>
            {cap.can_receive || cap.can_view_entries || cap.can_view_requests ? <StockHistory nav={history} read={read} cap={cap} focused={focused}/> : <Text>No stock history is available with your permissions.</Text>}
		</> :
			<View style={{padding:spacing.md,gap:spacing.sm}}>
				<Button icon="arrow-left" onPress={close}>Back to POS</Button>
				<Text variant="headlineSmall">Stock</Text>
				{!isOnline ? <Text>Reconnect to open Stock.</Text> : error ? <><Text>{error}</Text><Button onPress={retry}>Retry</Button></> :
					cap ? <Text>No stock actions are available for this profile.</Text> : <ActivityIndicator/>}
			</View>}
	</SafeAreaView>;
}


function Picker({
	label,
	choices,
	selected,
	onSelect,
	error,
}: {
	label: string;
	choices: string[];
	selected: string;
	onSelect: (s: string) => void;
	error?: string;
}) {
	const palette = useSellingPalette();
	const [open, show] = useState(false),
		[query, search] = useState("");
	return (
		<View>
			<Button
				mode="outlined"
				style={error ? {borderColor:palette.error} : undefined}
				onPress={() => {
					show(!open);
					search("");
				}}
			>
				{label}: {selected || "Select"}
			</Button>
			{error && <Text accessibilityRole="alert" style={{color:palette.error,fontSize:12}}>{error}</Text>}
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

function SelectedItems({title,rows,disabled,onAdd,error}:{title:string;rows:Line[];disabled:boolean;onAdd:()=>void;error?:string}) {
  const palette=useSellingPalette();
  return <View style={{gap:spacing.sm}}>
    <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}>
      <Text variant="titleMedium" style={{flex:1}}>{title}</Text>
      <Button textColor={palette.primary} icon="plus" disabled={disabled} onPress={onAdd}>Add items</Button>
    </View>
    {rows.map(row=><View key={code(row.item)} style={{flexDirection:"row",gap:spacing.sm,paddingVertical:spacing.sm,borderBottomWidth:1,borderColor:palette.border}}>
      <View style={{flex:1}}><Text>{row.item.item_name || code(row.item)}</Text><Text variant="bodySmall" style={{color:palette.onSurfaceMuted}}>{code(row.item)}</Text></View>
      <Text style={{fontVariant:["tabular-nums"],maxWidth:"40%"}}>{row.qty} {row.uom}</Text>
    </View>)}
    {!rows.length && <Text style={{color:palette.onSurfaceMuted}}>No items selected.</Text>}
    {error && <Text accessibilityRole="alert" style={{color:palette.error}}>{error}</Text>}
  </View>;
}

export function Editor({
	profile,
	draft,
	mode,
	cap,
	read,
	write,
	close,
}: {
	profile: string;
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
	const [selecting, selectItems] = useState<"inputs"|"outputs"|null>(null);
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
	const dateInput = useRef<NativeTextInput>(null);
	const { scrollRef: formScrollRef, targetRef: formTargetRef, reveal: revealFormError } = useValidationScroll();
	const [attemptedSave, setAttemptedSave] = useState(false);
	const dateError = attemptedSave && !/^\d{4}-\d{2}-\d{2}$/.test(date) ? "Enter the required date as YYYY-MM-DD." : "";
	const req = mode === "request",
		layout = choice?.layout;
	const sectionError = (rows: Line[]) => !attemptedSave ? "" : !rows.length ? "Add at least one item." :
		rows.some(row => !Number.isFinite(Number(row.qty)) || Number(row.qty) <= 0) ? "Enter a positive quantity for each item. Open Add items to correct it." : "";
	let itemIssue: StockItemValidationError | undefined;
	if (attemptedSave && !req && choice) {
		try { entryPayload(choice, source, target, inputs, outputs); }
		catch (error) { if (error instanceof StockItemValidationError) itemIssue = error; }
	}
	const itemError = (section: "inputs" | "outputs") => itemIssue?.section === section
		? `${itemIssue.itemCode}: ${itemIssue.message} Open Add items to correct it.` : "";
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
			if (selecting) return false;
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
	async function save() {
		setAttemptedSave(true);
		if (!req && choice && !draft?.mapped_return) {
			try { entryPayload(choice, source, target, inputs, outputs); }
			catch (error) {
				const section = error instanceof StockItemValidationError ? error.section :
					(layout !== "receipt" && !source) || (layout !== "issue" && !target) || (layout === "transfer" && source === target) ? "warehouses" :
					!inputs.length ? "inputs" : "outputs";
				revealFormError(section);
				throw error;
			}
		}
		if (req) {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
				dateInput.current?.focus();
				return;
			}
			const items = inputs.map((r) => ({
				item_code: code(r.item),
				qty: Number(r.qty),
				uom: r.uom,
			}));
			if (
				!items.length ||
				items.some((r) => !Number.isFinite(r.qty) || r.qty <= 0)
			) {
				revealFormError("inputs");
				throw Error("Add an item and enter a positive quantity.");
			}
			record(
				await write<Saved>("create_request", {
					items,
					required_by: date,
					save_only: true,
					...(draft ? {draft_name:draft.name,draft_modified:draft.modified,notes} : {}),
					request_key: (key.current ??=
						"mobile-stock-" +
						Date.now() +
						"-" +
						Math.random().toString(36).slice(2)),
				}),
			);
			if (draft) close();
		} else if (choice) {
			const payload = draft?.mapped_return ? {
				stock_entry_type: choice.name, source, target, outputs: [],
				inputs: inputs.map(row=>({row_id:row.item.row_id,item_code:code(row.item),qty:Number(row.qty),uom:row.uom})), values: {},
			} : entryPayload(choice, source, target, inputs, outputs);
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

  const inputTitle=req?"Requested items":layout==="conversion"?(choice?.purpose==="Manufacture"?"Consumed materials":"Consumed items"):layout==="receipt"?"Incoming items":layout==="issue"?"Outgoing items":choice?.purpose==="Material Transfer for Manufacture"?"Materials to transfer":"Items to transfer";
  const outputTitle=choice?.purpose==="Manufacture"?"Finished goods":"Produced items";
  const inputWarehouse=req?cap.warehouse:layout==="receipt"?target:source;
  if(saved && req)return <StockDocumentScreen profile={profile} kind="request" name={saved.name} close={backToStock}/>;
  if(selecting)return <StockItemSelector title={selecting==="inputs"?inputTitle:outputTitle}
    warehouse={selecting==="inputs"?inputWarehouse:target} request={req}
    inward={selecting==="outputs" || layout==="receipt"} initial={selecting==="inputs"?inputs:outputs}
    other={selecting==="inputs"?outputs:inputs} read={itemRead} currency={form?.currency||""}
    manual={layout==="receipt"} repack={selecting==="outputs" && choice?.purpose==="Repack"}
    single={selecting==="outputs" && choice?.purpose==="Manufacture"}
    onCancel={()=>selectItems(null)} onConfirm={rows=>{if(selecting==="inputs")setInputs(rows);else setOutputs(rows);selectItems(null);fail("");}}/>;
	return (
		<View style={{flex:1}}>
			<View style={{flexDirection:"row",alignItems:"center",backgroundColor:palette.surface,borderBottomWidth:1,borderColor:palette.borderSubtle,paddingVertical:spacing.sm}}>
				<IconButton icon="arrow-left" accessibilityLabel={mode ? "Back to stock" : "Back to POS"} onPress={leave} disabled={busy}/>
				<View style={{flex:1,paddingRight:spacing.md}}>
					<Text accessibilityRole="header" variant="titleLarge">{draft?"Edit "+draft.name:req ? "Material request" : "Stock entry"}</Text>
					<Text variant="bodySmall" style={{color:palette.onSurfaceMuted}}>{cap.warehouse}</Text>
				</View>
			</View>
			<KeyboardAwareFormScroll ref={formScrollRef} key={mode ?? "home"} style={{flex:1}} contentContainerStyle={{padding:spacing.md,gap:spacing.md}}>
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
						<View>
						<TextInput
							ref={dateInput}
							accessibilityLabel="Required by"
							label="Required by (YYYY-MM-DD) *"
							error={!!dateError}
							value={date}
							onChangeText={setDate}
						/>
						{dateError && <Text accessibilityRole="alert" style={{color:palette.error,fontSize:12}}>{dateError}</Text>}
						</View>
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
					{layout && form && !draft?.mapped_return && (
						<View ref={view => formTargetRef("warehouses")(view)} collapsable={false} style={{gap:12}}>
							{layout !== "receipt" && (
								<Picker
									label="Source warehouse"
									error={attemptedSave && !source ? "Select a source warehouse." : undefined}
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
									error={attemptedSave && (!target || (layout === "transfer" && source === target)) ? "Select a different destination warehouse." : undefined}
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
						</View>
					)}
                    {draft?.mapped_return ? <View style={{gap:12}}>
                      <Text variant="labelLarge">Source warehouse</Text><Text>{source}</Text>
                      <Text variant="labelLarge">Target warehouse</Text><Text>{target}</Text>
                      <Text variant="titleMedium">{inputTitle}</Text>
                      {inputs.map((row,index)=><View key={row.item.row_id} style={{gap:4,paddingVertical:8,borderBottomWidth:1,borderColor:palette.borderSubtle}}>
                        <Text>{row.item.item_name}</Text>
                        <Text>{code(row.item)} · {row.uom}{row.item.quantity_locked ? " · Approved tracking retained" : ""}</Text>
                        <TextInput mode="outlined" label={"Quantity for "+row.item.item_name} accessibilityLabel={"Quantity for "+row.item.item_name} keyboardType="decimal-pad"
                          disabled={busy || row.item.quantity_locked} value={row.qty} onChangeText={qty=>setInputs(previous=>previous.map((r,i)=>i===index?{...r,qty}:r))}/>
                      </View>)}
                    </View> : (req || layout) && <View ref={view => formTargetRef("inputs")(view)} collapsable={false}><SelectedItems title={inputTitle} rows={inputs} error={sectionError(inputs) || itemError("inputs")} disabled={!inputWarehouse || busy} onAdd={()=>selectItems("inputs")}/></View>}
                    {layout==="conversion" && <View ref={view => formTargetRef("outputs")(view)} collapsable={false}><SelectedItems title={outputTitle} rows={outputs} error={sectionError(outputs) || itemError("outputs")} disabled={!target || busy} onAdd={()=>selectItems("outputs")}/></View>}
					{draft && <TextInput label={req?"Notes":"Remarks"} value={notes} onChangeText={setNotes} multiline/>}
				</View>
			)}
			{error && <Text accessibilityRole="alert">{error}</Text>}
			</KeyboardAwareFormScroll>
			{!saved && mode && (req || layout) && (
					<View style={{padding:spacing.md,backgroundColor:palette.surface,borderTopWidth:1,borderColor:palette.borderSubtle}}>
						<Button
							mode="contained"
							loading={busy}
							disabled={busy || uncertain}
							onPress={() => void action(save)}
						>
							Save
						</Button>
					</View>
			)}
		</View>
	);
}
