import { prepareDrop, restoreDrop } from "@/features/pos/cashDrops";

const draft = (amount: string) =>
	prepareDrop("Till", "OPEN-1", amount, " Jane ", " Bag 1 ", 123.45, 2);
test.each(["123.46", "0", "-1", "1.001", "", "Infinity"])(
	"rejects an invalid handover: %s",
	(amount) => {
		expect(() => draft(amount)).toThrow();
	},
);
test("retries a full drawer handover with the original reference and exact payload", () => {
	const cmd = draft("123.45");
	expect(cmd).toMatchObject({
		received_by: "Jane",
		amount: "123.45",
		bag_reference: "Bag 1",
	});
	expect(restoreDrop(JSON.stringify(cmd), "Till", "OPEN-1")).toEqual(cmd);
	expect(cmd).not.toHaveProperty("pin");
	expect(draft("123.45").request_id).not.toBe(cmd.request_id);
});
test("rejects an empty receiver, corrupt journal or another shift", () => {
	expect(() => prepareDrop("Till", "OPEN-1", "1", " ", "", 2, 2)).toThrow();
	expect(() => restoreDrop("invalid", "Till", "OPEN-1")).toThrow();
	expect(() =>
		restoreDrop(JSON.stringify(draft("10")), "Till", "OPEN-2"),
	).toThrow();
});
