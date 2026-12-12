import type { BottomTabBarProps } from "expo-router/js-tabs";
import { router, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WorkspaceNavigation } from "@/features/pos/components/PosBottomNavigation";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { moreDestinations, RESTAURANT_TABS, type RestaurantTabName } from "@/features/restaurant/navigation";

export function RestaurantTabBar({ state, navigation, visible }: BottomTabBarProps & { visible: RestaurantTabName[] }) {
  const restaurant = useRestaurant();
  const allowed = moreDestinations(restaurant);
  const go = (href: Href) => () => router.navigate(href);
  return <WorkspaceNavigation<RestaurantTabName>
    activeTab={state.routes[state.index]?.name}
    bottomInset={useSafeAreaInsets().bottom}
    primary={RESTAURANT_TABS.filter(t=>visible.includes(t.name) && t.name!=="more" && t.name!=="close-shift").map(t=>({...t,tab:t.name}))}
    closeShift={visible.includes("close-shift") ? "close-shift" : undefined}
    showMore={visible.includes("more")}
    stockProfile={restaurant.needsShift && restaurant.shiftReady ? restaurant.posProfile : undefined}
    actions={[
      ...(allowed.sales ? [{label:"Sales history",icon:"receipt-text-outline" as const,run:go("/(restaurant)/more/sales")}] : []),
      ...(allowed.payments ? [{label:"Payments",icon:"credit-card-outline" as const,run:go("/(restaurant)/more/payments")}] : []),
      ...(allowed.customers ? [{label:"Customers",icon:"account-group-outline" as const,run:go("/(restaurant)/more/customers")}] : []),
      {label:"Profile & settings",icon:"account-circle-outline",run:go("/(restaurant)/more")},
    ]}
    onTabChange={name=>{
      const route=state.routes.find(row=>row.name===name);
      if (!route) return;
      const event=navigation.emit({type:"tabPress",target:route.key,canPreventDefault:true});
      if (!event.defaultPrevented && state.routes[state.index]?.name!==name) navigation.navigate(name);
    }} />;
}
