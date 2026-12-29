import {
	returnForm,
	returnPayload,
	type ReturnItem,
	type ReturnRecord,
} from "@/features/returns/model";

const item: ReturnItem = {
	source_document_type: "Stock Entry",
	source_document: "Receipt",
	source_item: "ROW-1",
	item_code: "MILK",
	item_name: "Milk",
	requested_return_qty: 5,
	uom: "Carton",
	stock_uom: "Pcs",
	conversion_factor: 12,
	batch_no: "B1",
};
const preview = { items: [item], sources: [] };
function completed() {
	const form = returnForm(preview);
	form.rows[0].quantity = "2";
	form.reason = "Damaged";
	form.warehouse = "Returns";
	form.method = "Company delivery";
	return form;
}

it("keeps a stable retry key and sends no client valuation/UOM override", () => {
	const form = completed();
	const first = returnPayload(form, "Depot");
	expect(returnPayload(form, "Depot")).toEqual(first);
	expect(first).toHaveProperty("idempotency_key", form.key);
	expect(first.items[0]).toMatchObject({
		source_item: "ROW-1",
		batch_no: "B1",
		qty: 2,
		reason: "Damaged",
	});
	expect(first.items[0]).not.toHaveProperty("conversion_factor");
});
it.each(["-1", "NaN", "Infinity", "6"])(
	"rejects invalid quantity %s",
	(quantity) => {
		const form = completed();
		form.rows[0].quantity = quantity;
		expect(() => returnPayload(form, "Depot")).toThrow();
	},
);
it("requires selected items, reasons and logistics fields", () => {
	const form = returnForm(preview);
	expect(() => returnPayload(form, "Customer")).toThrow("Select at least one");
	form.rows[0].quantity = "1";
	expect(() => returnPayload(form, "Customer")).toThrow("return reason");
	form.reason = "Damaged";
	expect(() => returnPayload(form, "Customer")).toThrow("warehouse");
});
it("preserves draft quantities and per-item reasons while loading live availability", () => {
	const record = {
		name: "RET-1",
		modified: "revision-1",
		return_warehouse: "Returns",
		delivery_method: "Company delivery",
		items: [
			{
				...item,
				requested_return_qty: 2,
				return_reason_notes: "Original reason",
			},
		],
		sources: [],
	} as unknown as ReturnRecord;
	const form = returnForm(preview, record);
	expect(form.rows[0].item.requested_return_qty).toBe(5);
	expect(form.rows[0].quantity).toBe("2");
	const payload = returnPayload(form, "Depot");
	expect(payload).toMatchObject({
		name: "RET-1",
		modified: "revision-1",
		items: [expect.objectContaining({ qty: 2, reason: "Original reason" })],
	});
	expect(payload).not.toHaveProperty("idempotency_key");
});
it("refuses to silently drop an unavailable saved item", () => {
	expect(() =>
		returnForm({ items: [], sources: [] }, { items: [item] } as ReturnRecord),
	).toThrow("no longer available");
});
it("keeps customer pickup addresses and selected serial numbers", () => {
	const form = completed();
	form.rows[0].serials = "S1\nS2";
	form.sources = [
		{
			document_type: "Delivery Note",
			source_document: "DN-1",
			pickup_address: "Customer depot",
		},
	];
	expect(returnPayload(form, "Customer")).toMatchObject({
		pickup_addresses: form.sources,
		items: [expect.objectContaining({ serial_no: "S1\nS2" })],
	});
	expect(returnPayload(form, "Depot").pickup_addresses).toEqual([]);
});
