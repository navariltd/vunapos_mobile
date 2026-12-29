export type Layout = "issue" | "receipt" | "transfer" | "conversion";
export type Choice = { name: string; purpose: string; layout: Layout | null };
export type Item = {
	row_id?: string;
	quantity_locked?: boolean;
	image?: string | null;
	actual_qty?: number;
	item_code?: string;
	name: string;
	item_name: string;
	stock_uom: string;
	has_batch_no?: number;
	has_serial_no?: number;
	rate?: number | null;
	valuation_rate?: number | null;
	currency?: string;
	uoms?: { uom: string; conversion_factor: number }[];
};
export type Allocation = { batch_no?: string; serial_no?: string; qty: string };
export type Line = { item: Item; qty: string; uom: string; rate: string; tracking?: Allocation[]; extra?:Record<string,string> };
export const code = (item: Item) => item.item_code || item.name;
export class StockItemValidationError extends Error {
	constructor(message: string, public section: "inputs" | "outputs", public itemCode: string) {
		super(message);
		this.name = "StockItemValidationError";
	}
}
export const factorOf = (row: Line) => row.uom === row.item.stock_uom ? 1 :
	Number(row.item.uoms?.find(u => u.uom === row.uom)?.conversion_factor);

function allocations(row: Line, inward: boolean) {
	if (!row.item.has_batch_no && !row.item.has_serial_no) return {};
	const seen = new Set<string>();
	const tracking = (row.tracking ?? []).map(part => {
		const serial = part.serial_no?.trim(), batch = part.batch_no?.trim(), qty = Number(part.qty);
		const id = row.item.has_serial_no ? serial : batch;
		if (!id || seen.has(id) || !Number.isFinite(qty) || qty <= 0 ||
			(row.item.has_serial_no && qty !== 1) ||
			(row.item.has_batch_no && (inward || !row.item.has_serial_no) && !batch))
			throw Error(`Check batches, serials and quantities for ${code(row.item)}.`);
		seen.add(id);
		return { ...(batch && {batch_no:batch}), ...(serial && {serial_no:serial}), qty };
	});
	const required = Number(row.qty) * factorOf(row);
	if (!tracking.length || Math.abs(required - tracking.reduce((sum,a)=>sum+a.qty,0)) > 1e-8)
		throw Error(`Allocate ${required} ${row.item.stock_uom} for ${code(row.item)} before saving.`);
	return {tracking};
}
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
	function serialize(row: Line, manual: boolean, inward: boolean, required = false) {
		const qty = Number(row.qty);
		if (!Number.isFinite(qty) || qty <= 0)
			throw Error("Enter a positive quantity for each item.");
		if (!Number.isFinite(factorOf(row)) || factorOf(row) <= 0) throw Error("Select a configured unit.");
		if (
			manual &&
			(required || row.rate.trim()) &&
			!(Number.isFinite(Number(row.rate)) && Number(row.rate) > 0)
		)
			throw Error("Enter a positive valuation rate.");
		return {
			...row.extra,
			item_code: code(row.item),
			qty,
			...(row.uom !== row.item.stock_uom && { uom: row.uom }),
			...allocations(row, inward),
			...(manual && row.rate.trim() ? { manual_rate: Number(row.rate) } : {}),
		};
	}
	const multi = purpose === "Repack" && outputs.length > 1;
	function serializeSection(rows: Line[], section: "inputs" | "outputs", manual: boolean, inward: boolean, required = false) {
		return rows.map(row => {
			try { return serialize(row, manual, inward, required); }
			catch (error) {
				if (error instanceof Error) throw new StockItemValidationError(error.message, section, code(row.item));
				throw error;
			}
		});
	}
	return {
		stock_entry_type: choice.name,
		source: layout === "receipt" ? "" : source,
		target: layout === "issue" ? "" : target,
		values: {},
		inputs: serializeSection(inputs, "inputs", layout === "receipt", layout === "receipt"),
		outputs:
			layout === "conversion"
				? serializeSection(outputs, "outputs", multi, true, multi)
				: [],
	};
}
