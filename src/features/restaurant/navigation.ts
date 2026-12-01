import type { ComponentProps } from "react";
import type { MaterialCommunityIcons } from "@expo/vector-icons";

import { isKitchenOnlyUser } from "@/features/restaurant/logic/restaurantRoles";
import type { RestaurantBootstrap, RestaurantContextValue } from "@/features/restaurant/context/RestaurantContext";

export function moreDestinations({ kitchenOnly, canTakePayment, profile }: Pick<RestaurantContextValue, "kitchenOnly" | "canTakePayment" | "profile">) {
  return {
    sales: !kitchenOnly,
    customers: !kitchenOnly && Boolean(profile.allow_customer_management),
    payments: !kitchenOnly && canTakePayment && Boolean(profile.allow_customer_payments),
  };
}

/** Route names of the tabs under src/app/(restaurant). */
export type RestaurantTabName = "sell" | "orders" | "kitchen" | "more" | "close-shift";

export type RestaurantTab = {
  name: RestaurantTabName;
  label: string;
  icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
};

export const RESTAURANT_TABS: readonly RestaurantTab[] = [
  { name: "sell", label: "Home", icon: "home-outline" },
  { name: "orders", label: "Open Orders", icon: "clipboard-text-outline" },
  { name: "kitchen", label: "Kitchen", icon: "chef-hat" },
  { name: "close-shift", label: "Close Shift", icon: "logout-variant" },
  { name: "more", label: "More", icon: "dots-horizontal" },
];

/** Kitchen-only staff use the header shortcut for their profile. */
export function visibleRestaurantTabs(kitchenOnly: boolean): RestaurantTabName[] {
  return kitchenOnly ? ["kitchen"] : RESTAURANT_TABS.map((tab) => tab.name);
}

export function restaurantHomeHref(bootstrap: RestaurantBootstrap | null) {
  const profile = bootstrap?.pos_profile;
  const kitchenOnly = isKitchenOnlyUser(profile?.restaurant_roles ?? [], Boolean(profile?.can_manage_restaurant));
  return kitchenOnly ? ("/(restaurant)/kitchen" as const) : ("/(restaurant)/sell" as const);
}
