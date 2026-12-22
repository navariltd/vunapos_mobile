import {
	minorUnitsToInput,
	parsePaymentAmount,
	totalToMinorUnits,
} from "./paymentAllocation";
import { newId } from "@/features/restaurant/logic/ids";

export type CashPreviewFields = {
	cash_drop_controls?: {
		mode: string;
		safe: string;
		bank?: string;
		requires_pin: boolean;
		can_bank: boolean;
	} | null;
	cash_drops?: {
		name: string;
		amount: number;
		mode_of_payment: string;
		status: string;
	}[];
};

export type DropCommand = ReturnType<typeof prepareDrop>;
export class CashDropFieldError extends Error {
	constructor(public field: "amount" | "receiver" | "bag" | "pin", message: string) {
		super(message);
	}
}
export function prepareDrop(
	profile: string,
	shift: string,
	raw: string,
	receiver: string,
	bag: string,
	available: number,
	precision: number,
) {
	const amount = parsePaymentAmount(raw, precision);
	if (amount === null || amount <= 0)
		throw new CashDropFieldError("amount", "Enter a positive amount using the currency precision.");
	if (
		!Number.isFinite(available) ||
		amount > totalToMinorUnits(available, precision)
	)
		throw new CashDropFieldError("amount", "The amount exceeds the expected cash in this drawer.");
	if (
		!receiver.trim() ||
		receiver.trim().length > 140 ||
		bag.trim().length > 140
	)
		throw new CashDropFieldError(bag.trim().length > 140 ? "bag" : "receiver",
			"Enter the receiver’s name. Names and bag references must be at most 140 characters.",
		);
	return {
		pos_profile: profile,
		opening_entry: shift,
		request_id: newId(),
		amount: minorUnitsToInput(amount, precision),
		received_by: receiver.trim(),
		bag_reference: bag.trim(),
	};
}

export function restoreDrop(
	raw: string | null,
	profile: string,
	shift: string,
): DropCommand | null {
	if (raw === null) return null;
	const cmd = JSON.parse(raw) as DropCommand;
	if (
		!cmd ||
		cmd.pos_profile !== profile ||
		cmd.opening_entry !== shift ||
		typeof cmd.request_id !== "string" ||
		!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(cmd.request_id) ||
		typeof cmd.amount !== "string" ||
		(parsePaymentAmount(cmd.amount, 6) ?? 0) <= 0 ||
		typeof cmd.received_by !== "string" ||
		!cmd.received_by.trim() ||
		typeof cmd.bag_reference !== "string"
	) {
		throw Error("Invalid cash drop recovery record.");
	}
	return cmd;
}
