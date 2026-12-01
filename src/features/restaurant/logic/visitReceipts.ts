import type {
	RestaurantPaymentMode,
	SessionBillDTO,
	PaymentInput,
} from "../types";

/** A persisted receipt is never editable cash. Block ambiguity before collecting anything else. */
export function visitReceipts(
	bill: SessionBillDTO,
	modes: RestaurantPaymentMode[],
	precision: number,
) {
	const factor = 10 ** precision;
	const total = Math.round(
		Number(
			bill.invoice.totals.rounded_total || bill.invoice.totals.grand_total || 0,
		) * factor,
	);
	const links = bill.gateway_links ?? [];
	const seen = new Set<string>();
	let allocated = 0;
	let error = "";
	const payments: PaymentInput[] = [];
	for (const link of links) {
		const amount = Math.round(Number(link.amount) * factor);
		if (link.handover_required)
			error ||= "Manager handover is required before checkout.";
		if (
			!Number.isSafeInteger(amount) ||
			amount <= 0 ||
			seen.has(link.mode_of_payment) ||
			(link.currency &&
				bill.session?.currency &&
				link.currency !== bill.session.currency) ||
			!modes.some(
				(m) =>
					m.mode_of_payment === link.mode_of_payment &&
					m.payment_gateway &&
					m.payment_gateway === link.payment_gateway,
			)
		)
			error ||=
				"The receipts do not match this till. Ask accounts to reconcile them.";
		seen.add(link.mode_of_payment);
		allocated += amount;
		if (!["Paid", "Authorized"].includes(link.status))
			error ||= "Check the pending payment before collecting another payment.";
		else
			payments.push({
				mode_of_payment: link.mode_of_payment,
				amount: amount / factor,
				gateway_payment_link: link.name,
				reference_no: link.transaction_reference || undefined,
			});
	}
	if (allocated > total)
		error ||=
			"Receipts exceed this bill. Ask accounts to reconcile the excess.";
	return {
		error,
		payments,
		remaining: Math.max(0, total - allocated) / factor,
		allocated: allocated / factor,
	};
}
