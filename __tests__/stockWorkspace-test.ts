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
