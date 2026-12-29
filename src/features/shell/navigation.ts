import type { ComponentProps } from "react";
import type { MaterialCommunityIcons } from "@expo/vector-icons";
import type { PosNavigationTab } from "@/features/pos/types";

export type Mode = "Retail" | "Restaurant";
export type NavContext = {
	mode: Mode;
	kitchenOnly?: boolean;
	kitchen?: boolean;
	sales?: boolean;
	payments?: boolean;
	customers?: boolean;
	stock?: boolean;
	returns?: boolean;
};
type Placement = "primary" | "secondary";
type Entry = {
	id: string;
	label: string;
	icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
	Retail?: Placement;
	Restaurant?: Placement;
	retailTab?: PosNavigationTab;
	restaurantTab?: string;
	href?:
		| "/profile"
		| "/(restaurant)/more/sales"
		| "/(restaurant)/more/payments"
		| "/(restaurant)/more/customers"
		| "/(restaurant)/more"
		| "/stock"
		| "/return-requests";
	when?: (c: NavContext) => boolean;
	aliases?: string[];
};
export const registry = [
	{
		id: "home",
		label: "Home",
		icon: "home-outline",
		Retail: "primary",
		Restaurant: "primary",
		retailTab: "Home",
		restaurantTab: "sell",
	},
	{
		id: "orders",
		label: "Open Orders",
		icon: "clipboard-text-outline",
		Restaurant: "primary",
		restaurantTab: "orders",
	},
	{
		id: "kitchen",
		label: "Kitchen",
		icon: "chef-hat",
		Restaurant: "primary",
		restaurantTab: "kitchen",
		when: c=>c.kitchen!==false,
	},
	{
		id: "sales",
		label: "Sales",
		icon: "receipt-text-outline",
		Retail: "primary",
		Restaurant: "secondary",
		retailTab: "Invoices",
		href: "/(restaurant)/more/sales",
		aliases: ["/more/invoice"],
		when: (c) => c.sales !== false,
	},
	{
		id: "payments",
		label: "Payments",
		icon: "wallet-outline",
		Retail: "primary",
		Restaurant: "secondary",
		retailTab: "Payments",
		href: "/(restaurant)/more/payments",
		when: (c) => !!c.payments,
	},
	{
		id: "stock",
		label: "Stock",
		icon: "package-variant-closed",
		Retail: "primary",
		Restaurant: "secondary",
		retailTab: "Stock",
		href: "/stock",
		when: (c) => !!c.stock,
	},
	{
		id: "returns", label: "Return Requests", icon: "undo-variant",
		Retail: "secondary", Restaurant: "secondary", href: "/return-requests",
		when: (c) => !!c.returns,
	},
	{
		id: "shift",
		label: "Shift",
		icon: "clock-outline",
		Retail: "primary",
		Restaurant: "primary",
		retailTab: "Close Shift",
		restaurantTab: "close-shift",
	},
	{
		id: "customers",
		label: "Customers",
		icon: "account-group-outline",
		Retail: "secondary",
		Restaurant: "secondary",
		retailTab: "Customers",
		href: "/(restaurant)/more/customers",
		aliases: ["/more/customer"],
		when: (c) => !!c.customers,
	},
	{
		id: "profile",
		label: "Profile & settings",
		icon: "account-circle-outline",
		Retail: "secondary",
		Restaurant: "secondary",
		restaurantTab: "more",
		href: "/profile",
	},
] as const satisfies readonly Entry[];

export function resolveNavigation(context: NavContext) {
	const permitted = (registry as readonly Entry[]).filter(
		(d) =>
			d[context.mode] &&
			(!context.kitchenOnly || d.id === "kitchen" || d.id === "profile") &&
			(!d.when || d.when(context))
	);
	const primary = permitted
		.filter((d) => d[context.mode] === "primary")
		.slice(0, 5);
	return {
		primary,
		secondary: permitted.filter((d) => !primary.includes(d)),
		permits: (id: string) => permitted.some((d) => d.id === id),
		allowsTab: (tab: PosNavigationTab) =>
			permitted.some((d) => d.retailTab === tab),
	};
}
export function matchesPath(d: Entry, pathname: string) {
	return (
		d.href?.replace("/(restaurant)", "") === pathname ||
		!!d.aliases?.includes(pathname)
	);
}
type Profile = {
	return_requests?: {customer:boolean;depot:boolean};
	allow_customer_management?: boolean;
	allow_customer_payments?: boolean;
	allow_payment_history?: boolean;
	allow_payment_reconciliation?: boolean;
	navigation_access?: {
		sales: boolean;
		customers: boolean;
		receive: boolean;
		history: boolean;
		reconcile: boolean;
	};
};
export function profileAccess(
	profile: Profile | undefined,
	mode: Mode,
	canTakePayment = true
) {
	const rights = profile?.navigation_access;
	const enabled =
		mode === "Retail"
			? profile?.allow_customer_payments !== false
			: !!profile?.allow_customer_payments;
	const canManagePayments = enabled && (mode === "Retail" || canTakePayment);
	const receive = canManagePayments && rights?.receive === true;
	const history =
		enabled &&
		profile?.allow_payment_history !== false &&
		rights?.history === true;
	const reconcile =
		canManagePayments &&
		profile?.allow_payment_reconciliation !== false &&
		rights?.reconcile === true;
	return {
		sales: rights?.sales === true,
		returns: Boolean(profile?.return_requests?.customer || profile?.return_requests?.depot),
		customers:
			!!profile &&
			(mode === "Retail"
				? profile.allow_customer_management !== false
				: !!profile.allow_customer_management) &&
			rights?.customers === true,
		receive,
		history,
		reconcile,
		payments: receive || history || reconcile,
	};
}
