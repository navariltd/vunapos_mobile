import {
	profileAccess,
	registry,
	resolveNavigation,
} from "@/features/shell/navigation";
import type { ComponentProps } from "react";
import type { MaterialCommunityIcons } from "@expo/vector-icons";

import { isKitchenOnlyUser } from "@/features/restaurant/logic/restaurantRoles";
import type {
	RestaurantBootstrap,
	RestaurantContextValue,
} from "@/features/restaurant/context/RestaurantContext";

export function moreDestinations({
	kitchenOnly,
	canTakePayment,
	profile,
}: Pick<RestaurantContextValue, "kitchenOnly" | "canTakePayment" | "profile">) {
	const nav = resolveNavigation({
		mode: "Restaurant",
		kitchenOnly,
		...profileAccess(profile, "Restaurant", canTakePayment),
	});
	return {
		sales: nav.permits("sales"),
		returns: nav.permits("returns"),
		customers: nav.permits("customers"),
		payments: nav.permits("payments"),
	};
}

/** Route names of the tabs under src/app/(restaurant). */
export type RestaurantTabName =
	| "sell"
	| "orders"
	| "kitchen"
	| "more"
	| "close-shift";

export type RestaurantTab = {
	name: RestaurantTabName;
	label: string;
	icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
};

export const RESTAURANT_TABS: readonly RestaurantTab[] = registry.flatMap((d) =>
	"restaurantTab" in d
		? [{ name: d.restaurantTab, label: d.label, icon: d.icon }]
		: []
);

/** Kitchen-only staff use the header shortcut for their profile. */
export function visibleRestaurantTabs(
	kitchenOnly: boolean,
	kitchen = true
): RestaurantTabName[] {
	const nav = resolveNavigation({ mode: "Restaurant", kitchenOnly, kitchen });
	return RESTAURANT_TABS.filter(
		(tab) =>
			nav.primary.some((d) => d.restaurantTab === tab.name) ||
			(!kitchenOnly && tab.name === "more")
	).map((tab) => tab.name);
}

export function restaurantHomeHref(bootstrap: RestaurantBootstrap | null) {
	const profile = bootstrap?.pos_profile;
	const kitchenOnly = isKitchenOnlyUser(
		profile?.restaurant_roles ?? [],
		Boolean(profile?.can_manage_restaurant)
	);
	return kitchenOnly
		? profile?.navigation_access?.kitchen
			? ("/(restaurant)/kitchen" as const)
			: ("/(restaurant)/more" as const)
		: ("/(restaurant)/sell" as const);
}
