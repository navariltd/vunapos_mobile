import type { BottomTabBarProps } from "expo-router/js-tabs";
import { router, type Href } from "expo-router";
import { useState } from "react";
import { List } from "react-native-paper";
import { Sheet } from "./Sheet";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WorkspaceBottomBar } from "@/features/pos/components/PosBottomNavigation";
import { moreDestinations, RESTAURANT_TABS, type RestaurantTabName } from "@/features/restaurant/navigation";

export function RestaurantTabBar({ state, navigation, visible }: BottomTabBarProps & { visible: RestaurantTabName[] }) {
  const insets = useSafeAreaInsets();
  const activeTab = state.routes[state.index]?.name;
  const [open, setOpen] = useState(false);
  const allowed = moreDestinations(useRestaurant());
  function choose(href: Href) {
    setOpen(false);
    router.navigate(href);
  }
  return <><WorkspaceBottomBar
    activeTab={activeTab}
    bottomInset={insets.bottom}
    items={RESTAURANT_TABS.filter(tab => visible.includes(tab.name)).map(tab => ({ ...tab, tab: tab.name, menuExpanded: tab.name === "more" ? open : undefined }))}
    onTabChange={(name) => {
      if (name === "more") {
        setOpen(true);
        return;
      }
      const route = state.routes.find(row => row.name === name);
      if (!route) return;
      const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
      if (!event.defaultPrevented && activeTab !== name) navigation.navigate(name);
    }}
  />
    {open && visible.includes("more") && <Sheet title="More" visible onClose={() => setOpen(false)}>
      {allowed.sales && <List.Item title="Sales history" left={p => <List.Icon {...p} icon="receipt-text-outline" />} onPress={() => choose("/(restaurant)/more/sales")} />}
      {allowed.payments && <List.Item title="Payments" left={p => <List.Icon {...p} icon="credit-card-outline" />} onPress={() => choose("/(restaurant)/more/payments")} />}
      {allowed.customers && <List.Item title="Customers" left={p => <List.Icon {...p} icon="account-group-outline" />} onPress={() => choose("/(restaurant)/more/customers")} />}
      <List.Item title="Profile & settings" left={p => <List.Icon {...p} icon="account-circle-outline" />} onPress={() => choose("/(restaurant)/more")} />
    </Sheet>}
  </>;
}
