import { useEffect, useState } from "react";
import {
	Alert,
	BackHandler,
	Pressable,
	View,
	useWindowDimensions,
} from "react-native";
import { Button, IconButton, Text, TextInput } from "react-native-paper";
import { PosItemSearch } from "@/features/pos/components/PosItemSearch";
import { PosItemCard } from "@/features/pos/components/PosItemCard";
import { PosItemListRow } from "@/features/pos/components/PosItemListRow";
import { PosSellingWorkspace } from "@/features/pos/components/PosSellingWorkspace";
import { PosCartDrawer } from "@/features/pos/components/PosCartDrawer";
import {
	PosCartBody,
	PosCartFooter,
} from "@/features/pos/components/PosCartLayout";
import { PosBarcodeScannerModal } from "@/features/pos/components/PosBarcodeScannerModal";
import { QuantityStepper } from "@/features/pos/components/QuantityStepper";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { returnItemKey, returnSelectionIssue, type ReturnForm } from "./model";

/** Same catalogue/cart primitives as stock receiving, with source-bound quantities. */
export function ReturnItemSelector({
	initial,
	source,
	disabled,
	onCancel,
	onConfirm,
}: {
	initial: ReturnForm["rows"];
	source: string;
	disabled: boolean;
	onCancel: () => void;
	onConfirm: (rows: ReturnForm["rows"]) => void;
}) {
	const [rows, setRows] = useState(() => initial.map((row) => ({ ...row })));
	const [included, setIncluded] = useState(() =>
		initial.map((row) => Number(row.quantity) > 0),
	);
	const [query, setQuery] = useState("");
	const [list, setList] = useState(false),
		[cart, setCart] = useState(false),
		[scanning, setScanning] = useState(false);
	const [expanded, setExpanded] = useState<string | null>(null);
	const [error, setError] = useState("");
	const palette = useSellingPalette();
	const { width } = useWindowDimensions();
	const wide = width >= 1280,
		columns = list ? 1 : width >= 800 ? 3 : 2;
	useEffect(() => {
		const back = BackHandler.addEventListener("hardwareBackPress", () => {
			if (scanning) setScanning(false);
			else if (cart) setCart(false);
			else onCancel();
			return true;
		});
		return () => back.remove();
	}, [scanning, cart, onCancel]);
	function update(index: number, value: string) {
		if (disabled) return;
		const item = rows[index].item;
		if (
			!Number.isFinite(Number(value)) ||
			Number(value) < 0 ||
			Number(value) > item.requested_return_qty
		) {
			Alert.alert(
				"Quantity unavailable",
				`Only ${item.requested_return_qty} ${item.uom} can be returned for ${item.item_name}.`,
			);
			return;
		}
		setRows((current) =>
			current.map((row, i) =>
				i === index ? { ...row, quantity: value } : row,
			),
		);
		setError("");
		if (Number(value) > 0)
			setIncluded((current) =>
				current.map((old, i) => (i === index ? true : old)),
			);
	}
	function add(index: number) {
		update(
			index,
			String(
				Number(rows[index].quantity || 0) +
					Math.min(1, rows[index].item.requested_return_qty),
			),
		);
	}
	async function scan(value: string) {
		if (disabled) return "Reconnect to select items.";
		const matches = rows.flatMap((row, i) =>
			row.item.item_code === value ||
			row.item.serial_no?.split(/\s+/).includes(value)
				? [i]
				: [],
		);
		if (matches.length !== 1)
			return matches.length
				? "Multiple source lines match. Select the intended line."
				: "No eligible item matches this code or serial.";
		add(matches[0]);
		return null;
	}
	const selected = rows.filter((_row, i) => included[i]);
	const content = (
		<>
			<PosCartBody>
				{!selected.length && <Text>Select an eligible item to return.</Text>}
				{rows.map((row, index) =>
					included[index] ? (
						<View
							key={returnItemKey(row.item)}
							style={{
								paddingVertical: 8,
								gap: 8,
								borderBottomWidth: 1,
								borderColor: palette.borderSubtle,
							}}
						>
							<View style={{ flexDirection: "row", alignItems: "center" }}>
								<Pressable
									accessibilityRole="button"
									accessibilityLabel={`Expand ${row.item.item_name}`}
									accessibilityState={{
										expanded: expanded === returnItemKey(row.item),
									}}
									style={{ flex: 1, minHeight: 44 }}
									onPress={() =>
										setExpanded(
											expanded === returnItemKey(row.item)
												? null
												: returnItemKey(row.item),
										)
									}
								>
									<Text variant="titleSmall">{row.item.item_name}</Text>
									<Text variant="bodySmall">
										{row.item.item_code}
										{row.item.batch_no ? ` · ${row.item.batch_no}` : ""}
									</Text>
								</Pressable>
								<IconButton
									icon="trash-can-outline"
									iconColor={palette.error}
									accessibilityLabel={`Remove ${row.item.item_name}`}
									disabled={disabled}
									onPress={() => {
										update(index, "0");
										setIncluded((current) =>
											current.map((old, i) => (i === index ? false : old)),
										);
									}}
								/>
							</View>
							<View
								style={{
									flexDirection: "row",
									flexWrap: "wrap",
									alignItems: "center",
									gap: 8,
								}}
							>
								<QuantityStepper
									name={row.item.item_name}
									value={row.quantity}
									disabled={disabled}
									decreaseDisabled={Number(row.quantity) <= 1}
									onChangeText={(value) => update(index, value)}
									onDecrease={() =>
										update(index, String(Number(row.quantity) - 1))
									}
									onIncrease={() => add(index)}
								/>
								<Text>{row.item.uom}</Text>
								<Text
									variant="bodySmall"
									style={{ marginLeft: "auto", color: palette.onSurfaceMuted }}
								>
									Available {row.item.requested_return_qty} {row.item.uom}
								</Text>
							</View>
							{expanded === returnItemKey(row.item) && (
								<View style={{ gap: 8 }}>
									<Text variant="bodySmall">{row.item.source_document}</Text>
									{!!row.item.serial_no && (
										<TextInput
											mode="outlined"
											label="Serial numbers"
											accessibilityLabel={`Serial numbers for ${row.item.item_name}`}
											multiline
											value={row.serials}
											disabled={disabled}
											onChangeText={(serials) =>
												setRows((current) =>
													current.map((old, i) =>
														i === index ? { ...old, serials } : old,
													),
												)
											}
										/>
									)}
								</View>
							)}
						</View>
					) : null,
				)}
			</PosCartBody>
			<PosCartFooter>
				<Button
					mode="contained"
					buttonColor={palette.primary}
					textColor={palette.onPrimary}
					disabled={disabled}
					onPress={() => {
						const issue = rows.some(
							(row, i) => included[i] && Number(row.quantity) <= 0,
						)
							? "Enter a positive quantity or remove the item."
							: returnSelectionIssue(rows);
						if (issue) {
							Alert.alert("Review items", issue);
							return;
						}
						onConfirm(rows.map((row) => ({ ...row })));
					}}
				>
					Confirm items
				</Button>
			</PosCartFooter>
		</>
	);
	return (
		<View style={{ flex: 1, backgroundColor: palette.background }}>
			<View
				style={{
					flexDirection: "row",
					alignItems: "center",
					borderBottomWidth: 1,
					borderColor: palette.border,
				}}
			>
				<IconButton
					icon="arrow-left"
					accessibilityLabel="Cancel item selection"
					onPress={onCancel}
				/>
				<View style={{ flex: 1 }}>
					<Text variant="titleMedium">Items to return</Text>
					<Text variant="bodySmall">{source}</Text>
				</View>
				<IconButton
					icon={list ? "view-grid-outline" : "format-list-bulleted"}
					accessibilityLabel={list ? "Grid view" : "List view"}
					onPress={() => setList(!list)}
				/>
			</View>
			<View style={{ flex: 1, flexDirection: "row" }}>
				<View style={{ flex: 1 }}>
					<PosItemSearch
						compact
						placeholder="Search items"
						value={query}
						onChangeText={setQuery}
						onSubmit={() => {
							if (query.trim())
								void scan(query.trim()).then((issue) => setError(issue || ""));
						}}
						onScanBarcode={() => setScanning(true)}
						scanDisabled={disabled}
					/>
					{!!error && (
						<Text accessibilityRole="alert" style={{ color: palette.error }}>
							{error}
						</Text>
					)}
					{disabled && <Text>Reconnect to select items.</Text>}
					<PosSellingWorkspace
						columns={columns}
						cartItemCount={selected.length}
						onOpenCart={wide ? undefined : () => setCart(true)}
						extraData={[rows, list, disabled]}
						keyExtractor={(item) => returnItemKey(item.source)}
						data={rows.flatMap(({ item }, index) =>
							[
								item.item_code,
								item.item_name,
								item.batch_no,
								item.source_document,
							].some(
								(value) => value?.toLowerCase().includes(query.toLowerCase()),
							)
								? [
										{
											item_code: item.item_code,
											item_name: `${item.item_name}${
												item.batch_no ? ` · ${item.batch_no}` : ""
											}${
												rows.filter(
													(row) => row.item.item_code === item.item_code,
												).length > 1
													? ` · Line ${index + 1}`
													: ""
											}`,
											stock_uom: item.uom,
											actual_qty: item.requested_return_qty,
											is_stock_item: true,
											stock_info_disabled: true,
											source: item,
											index,
										},
								  ]
								: [],
						)}
						ListEmptyComponent={
							<Text style={{ padding: 16 }}>No matching eligible items.</Text>
						}
						renderItem={({ item }) => {
							const props = {
								item,
								currency: "",
								hidePricing: true,
								ignoreStock: true,
								isAdding: disabled,
								onAdd: () => add(item.index),
							};
							return list ? (
								<PosItemListRow {...props} />
							) : (
								<View
									style={{
										width:
											((wide ? width - 420 : width) - 32 - 8 * (columns - 1)) /
											columns,
									}}
								>
									<PosItemCard {...props} />
								</View>
							);
						}}
					/>
				</View>
				{wide && (
					<View
						style={{
							width: 420,
							borderLeftWidth: 1,
							borderColor: palette.border,
						}}
					>
						<Text variant="titleMedium" style={{ padding: 16 }}>
							Cart · {selected.length} lines
						</Text>
						{content}
					</View>
				)}
			</View>
			{!wide && cart && (
				<PosCartDrawer lines={selected.length} onClose={() => setCart(false)}>
					{content}
				</PosCartDrawer>
			)}
			{scanning && (
				<PosBarcodeScannerModal
					visible
					onClose={() => setScanning(false)}
					onScan={scan}
				/>
			)}
		</View>
	);
}
