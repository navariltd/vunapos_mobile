import {
	entryPayload,
	type Layout,
	type Line,
} from "../src/features/stock/model";

const line = (name: string, rate = ""): Line => ({
	item: { name, item_name: name, stock_uom: "Nos" },
	qty: "2",
	uom: "Nos",
	rate,
});
const type = (purpose: string, layout: Layout) => ({
	name: purpose + " (Depot)",
	purpose,
	layout,
});
describe("mobile Stock Entry contract", () => {
	it.each(["issue", "receipt", "transfer", "conversion"] as const)("uses stock quantities for tracking in %s", layout => {
		const milk = line("Milk");
		milk.item = {...milk.item, has_batch_no:1, uoms:[{uom:"Case", conversion_factor:6}]};
		milk.uom = "Case";
		milk.tracking = [{batch_no:"A",qty:"7"}, {batch_no:"B",qty:"5"}];
		const output = {...line("Bottle"), item:{...line("Bottle").item, has_serial_no:1, has_batch_no:1},
			tracking:[{serial_no:"S1",batch_no:"Finished",qty:"1"},{serial_no:"S2",batch_no:"Finished",qty:"1"}]};
		const save = () => entryPayload(type("Depot operation",layout), "Stores", "Depot", [milk], layout==="conversion"?[output]:[]);
		expect(save().inputs[0]).toMatchObject({qty:2,uom:"Case",tracking:[{batch_no:"A",qty:7},{batch_no:"B",qty:5}]});
		milk.tracking[1].qty = "4";
		expect(save).toThrow("Allocate 12 Nos");
	});
	it("requires distinct serials and requires their batches on inward rows", () => {
		const r = {...line("Tracked"),item:{...line("Tracked").item,has_serial_no:1,has_batch_no:1},tracking:[{serial_no:"A",qty:"1"},{serial_no:"B",qty:"1"}]};
		expect(entryPayload(type("Issue","issue"), "Store","",[r],[]).inputs[0].tracking).toHaveLength(2);
		expect(()=>entryPayload(type("Receipt","receipt"), "","Store",[r],[])).toThrow();
		r.tracking[1].serial_no = "A";
		expect(()=>entryPayload(type("Issue","issue"),"Store","",[r],[])).toThrow();
	});
	it("posts receipt valuation and only a target, retaining the selected custom type", () => {
		expect(
			entryPayload(
				type("Material Receipt", "receipt"),
				"old",
				"Depot",
				[line("A", "12")],
				[],
			),
		).toEqual({
			source: "",
			target: "Depot",
			inputs: [{ item_code: "A", qty: 2, manual_rate: 12 }],
			outputs: [],
			values: {},
			stock_entry_type: "Material Receipt (Depot)",
		});
	});
	it("keeps outbound inputs separate from conversion output and does not send its estimated rate", () => {
		const p = entryPayload(
			type("Manufacture", "conversion"),
			"Stores",
			"Depot",
			[line("Raw", "9")],
			[line("Finished", "25")],
		);
		expect(p.inputs).toEqual([{ item_code: "Raw", qty: 2 }]);
		expect(p.outputs).toEqual([{ item_code: "Finished", qty: 2 }]);
		expect(
			entryPayload(
				type("Material Issue", "issue"),
				"Depot",
				"old",
				[line("A")],
				[],
			).target,
		).toBe("");
	});
	it("rejects invalid transfers, quantities, and ambiguous output valuations", () => {
		expect(() =>
			entryPayload(
				type("Material Transfer", "transfer"),
				"Depot",
				"Depot",
				[line("A")],
				[],
			),
		).toThrow();
		expect(() =>
			entryPayload(
				type("Material Issue", "issue"),
				"Depot",
				"",
				[{ ...line("A"), qty: "-1" }],
				[],
			),
		).toThrow();
		expect(() =>
			entryPayload(
				type("Repack", "conversion"),
				"Depot",
				"Depot",
				[line("A")],
				[line("B"), line("C")],
			),
		).toThrow();
	});
});
