export type ReturnSource = {
	document_type: string;
	source_document: string;
	pickup_address?: string;
};
export type ReturnItem = {
	source_document_type: string;
	source_document: string;
	source_item: string;
	item_code: string;
	item_name: string;
	requested_return_qty: number;
	uom: string;
	stock_uom?: string;
	conversion_factor?: number;
	batch_no?: string;
	serial_no?: string;
	return_reason_notes?: string;
	received_qty?: number;
	remaining_qty?: number;
};
export type ReturnPreview = { items: ReturnItem[]; sources: ReturnSource[] };
export type ReturnRecord = ReturnPreview & {
	can_create_stock_entry?: boolean;
	stock_entries?: { name: string; docstatus: number; can_open: boolean }[];
	stock_notices?: string[];
	name: string;
	modified: string;
	status: string;
	state?: string;
	docstatus: number;
	return_warehouse: string;
	delivery_method: string;
	can_edit: boolean;
	can_submit: boolean;
	actions: {
		action: string;
		next_state: string;
		next_docstatus?: number | null;
	}[];
};
export type ReturnForm = {
	rows: {
		item: ReturnItem;
		quantity: string;
		serials: string;
		reason: string;
	}[];
	sources: ReturnSource[];
	reason: string;
	warehouse: string;
	method: string;
	key: string;
	editing?: { name: string; modified: string };
};
export function returnItemKey(row: ReturnItem) {
	return JSON.stringify([
		row.source_document_type,
		row.source_document,
		row.source_item,
		row.batch_no || "",
	]);
}
export function returnForm(
	preview: ReturnPreview,
	record?: ReturnRecord,
): ReturnForm {
	const previous = new Map(
		record?.items.map((item) => [returnItemKey(item), item]),
	);
	if (
		record?.items.some(
			(item) =>
				!preview.items.some(
					(row) => returnItemKey(row) === returnItemKey(item),
				),
		)
	) {
		throw Error(
			"Some requested items are no longer available. Review this request in Transport before editing.",
		);
	}
	return {
		rows: preview.items.map((item) => {
			const old = previous.get(returnItemKey(item));
			return {
				item,
				quantity: String(old?.requested_return_qty || 0),
				serials: old?.serial_no || item.serial_no || "",
				reason: old?.return_reason_notes || "",
			};
		}),
		sources: preview.sources.map((source) => ({
			...source,
			pickup_address:
				record?.sources.find(
					(old) =>
						old.document_type === source.document_type &&
						old.source_document === source.source_document,
				)?.pickup_address ?? source.pickup_address,
		})),
		reason: "",
		warehouse: record?.return_warehouse || "",
		method: record?.delivery_method || "",
		key: `mobile-transport-return-${Date.now()}-${Math.random()
			.toString(36)
			.slice(2)}`,
		editing: record
			? { name: record.name, modified: record.modified }
			: undefined,
	};
}
export function returnPayload(form: ReturnForm, context: "Customer" | "Depot") {
	if (
		form.rows.some(
			(row) =>
				!Number.isFinite(Number(row.quantity)) || Number(row.quantity) < 0,
		)
	)
		throw Error("Enter valid, non-negative return quantities.");
	const items = form.rows
		.filter((row) => Number(row.quantity) > 0)
		.map((row) => {
			const qty = Number(row.quantity),
				reason = form.reason.trim() || row.reason.trim();
			if (qty > row.item.requested_return_qty)
				throw Error(
					`Return quantity for ${row.item.item_name} exceeds the available quantity.`,
				);
			if (!reason || reason.length > 1000)
				throw Error(
					"Enter a return reason (up to 1,000 characters) for the selected items.",
				);
			return {
				source_document_type: row.item.source_document_type,
				source_document: row.item.source_document,
				source_item: row.item.source_item,
				batch_no: row.item.batch_no,
				qty,
				reason,
				serial_no: row.serials,
			};
		});
	if (!items.length) throw Error("Select at least one item to return.");
	if (!form.warehouse || !form.method)
		throw Error("Choose the return warehouse and delivery method.");
	return {
		items,
		return_warehouse: form.warehouse,
		delivery_method: form.method,
		pickup_addresses: context === "Customer" ? form.sources : [],
		...(form.editing || { idempotency_key: form.key }),
	};
}

/** Selection validation only; logistics and reasons belong to the request editor. */
export function returnSelectionIssue(rows: ReturnForm["rows"]) {
	if (!rows.some((row) => Number(row.quantity) > 0))
		return "Select at least one item to return.";
	for (const { item, quantity, serials } of rows) {
		const value = Number(quantity || 0);
		if (
			!Number.isFinite(value) ||
			value < 0 ||
			value > item.requested_return_qty
		)
			return `Enter a quantity within the available amount for ${item.item_name}.`;
		if (value > 0 && item.serial_no) {
			const allowed = new Set(item.serial_no.split(/\s+/).filter(Boolean));
			const selected = serials.split(/\s+/).filter(Boolean);
			if (
				new Set(selected).size !== selected.length ||
				selected.some((serial) => !allowed.has(serial)) ||
				selected.length !== value * (item.conversion_factor || 1)
			)
				return `Select the matching serial numbers for ${item.item_name}.`;
		}
	}
	return "";
}
