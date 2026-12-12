export type Layout = "issue" | "receipt" | "transfer" | "conversion";
export type Choice = { name: string; purpose: string; layout: Layout | null };
export type Item = {
	item_code?: string;
	name: string;
	item_name: string;
	stock_uom: string;
	rate?: number | null;
	valuation_rate?: number | null;
	currency?: string;
	uoms?: { uom: string; conversion_factor: number }[];
};
export type Line = { item: Item; qty: string; uom: string; rate: string };
export const code = (item: Item) => item.item_code || item.name;
export function entryPayload(
	choice: Choice,
	source: string,
	target: string,
	inputs: Line[],
	outputs: Line[],
) {
	const { layout, purpose } = choice;
	if (!layout) throw Error("Create this entry type in Desk.");
	if ((layout !== "receipt" && !source) || (layout !== "issue" && !target))
		throw Error("Select the required warehouses.");
	if (layout === "transfer" && source === target)
		throw Error("Choose different warehouses.");
	if (!inputs.length || (layout === "conversion" && !outputs.length))
		throw Error("Add items to each required section.");
	if (purpose === "Manufacture" && outputs.length !== 1)
		throw Error("Choose one finished item.");
	function serialize(row: Line, manual: boolean, required = false) {
		const qty = Number(row.qty);
		if (!Number.isFinite(qty) || qty <= 0)
			throw Error("Enter a positive quantity for each item.");
		if (
			manual &&
			(required || row.rate.trim()) &&
			!(Number.isFinite(Number(row.rate)) && Number(row.rate) > 0)
		)
			throw Error("Enter a positive valuation rate.");
		return {
			item_code: code(row.item),
			qty,
			...(manual && row.rate.trim() ? { manual_rate: Number(row.rate) } : {}),
		};
	}
	const multi = purpose === "Repack" && outputs.length > 1;
	return {
		stock_entry_type: choice.name,
		source: layout === "receipt" ? "" : source,
		target: layout === "issue" ? "" : target,
		values: {},
		inputs: inputs.map((r) => serialize(r, layout === "receipt")),
		outputs:
			layout === "conversion"
				? outputs.map((r) => serialize(r, multi, multi))
				: [],
	};
}
