import { visitReceipts } from "@/features/restaurant/logic/visitReceipts";
import type {
	GatewayPaymentLinkDTO,
	SessionBillDTO,
} from "@/features/restaurant/types";

const mode = { mode_of_payment: "Mobile", payment_gateway: "G" };
const link = {
	...mode,
	name: "G1",
	amount: 45.25,
	status: "Paid",
	transaction_reference: "ABC",
};
function check(links: GatewayPaymentLinkDTO[]) {
	return visitReceipts(
		{
			invoice: { totals: { grand_total: 100.75 } },
			gateway_links: links,
		} as SessionBillDTO,
		[mode],
		2,
	);
}
it("allocates a recovered receipt exactly once and leaves only the unpaid balance", () => {
	expect(check([link])).toMatchObject({
		remaining: 55.5,
		allocated: 45.25,
		error: "",
		payments: [
			{
				mode_of_payment: "Mobile",
				amount: 45.25,
				gateway_payment_link: "G1",
				reference_no: "ABC",
			},
		],
	});
});
it.each([
	[{ ...link, status: "Pending" }],
	[{ ...link, handover_required: true }],
	[link, link],
	[{ ...link, payment_gateway: "Old" }],
	[{ ...link, amount: 110 }],
	[{ ...link, amount: NaN }],
])("blocks invalid or unresolved recovery", (...links) => {
	expect(check(links).error).toBeTruthy();
});
