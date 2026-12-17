import {NavigationProvider,useRail} from "@/features/shell/components/NavigationMenu";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";

import { AppLaunchScreen } from "@/components/splash/AppLaunchScreen";
import { LaunchReadyRoute } from "@/components/splash/LaunchReadiness";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { RestaurantChrome } from "@/features/restaurant/components/RestaurantChrome";
import { WaiterAlerts } from "@/features/restaurant/components/RestaurantAlerts";
import { RestaurantTabBar } from "@/features/restaurant/components/RestaurantTabBar";
import { RestaurantThemeProvider } from "@/features/restaurant/components/RestaurantThemeProvider";
import {
  RestaurantProvider,
  useOptionalRestaurant,
} from "@/features/restaurant/context/RestaurantContext";
import { RESTAURANT_TABS, visibleRestaurantTabs } from "@/features/restaurant/navigation";
import { RestaurantShiftGate } from "@/features/restaurant/screens/RestaurantShiftGate";
import { RestaurantPinProvider } from "@/features/restaurant/context/RestaurantPin";
import { useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";
import { useAppearance } from "@/theme/AppearanceProvider";

export default function RestaurantLayout() {
  return (
    <RestaurantThemeProvider>
      <RestaurantProvider>
        <RestaurantShell />
      </RestaurantProvider>
    </RestaurantThemeProvider>
  );
}

function RestaurantShell() {
  const { authState } = useAppSession();
  const snapshot = useRootPosBootstrapSnapshot();
  const restaurant = useOptionalRestaurant();
  const rail=useRail();
  const { palette } = useAppearance();

  if (authState !== "signedIn") return <Redirect href="/(auth)/sign-in" />;
  if (!restaurant) {
    if (!snapshot?.data && snapshot?.isLoading) {
      return <AppLaunchScreen message="Preparing your workspace…" />;
    }
    // The profile is not (or no longer) in Restaurant mode: let the root route decide.
    return <Redirect href="/" />;
  }

  // Every selling user works inside their own POS shift; kitchen-only staff do not.
  if (restaurant.needsShift && !restaurant.shiftReady) {
    return (
      <LaunchReadyRoute>
        <RestaurantChrome showProfileButton={false}>
          <RestaurantShiftGate />
        </RestaurantChrome>
      </LaunchReadyRoute>
    );
  }

  const visible = visibleRestaurantTabs(restaurant.kitchenOnly, restaurant.profile.navigation_access?.kitchen === true);
  const workspace = (
    <LaunchReadyRoute>
      <NavigationProvider><RestaurantChrome>
        {!restaurant.kitchenOnly && <WaiterAlerts />}
        <Tabs
          initialRouteName={restaurant.kitchenOnly ? (visible.includes("kitchen") ? "kitchen" : "more") : "sell"}
          screenOptions={{ headerShown: false, tabBarPosition:rail ? "left" : "bottom", sceneStyle: { backgroundColor: palette.background } }}
          tabBar={(props) => <RestaurantTabBar {...props} visible={visible} />}
        >
          {RESTAURANT_TABS.map((tab) => (
            <Tabs.Protected key={tab.name} guard={tab.name === "more" || visible.includes(tab.name)}>
              <Tabs.Screen name={tab.name} options={{ title: tab.label }} />
            </Tabs.Protected>
          ))}
        </Tabs>
      </RestaurantChrome></NavigationProvider>
    </LaunchReadyRoute>
  );
  if (!restaurant.profile.enable_salesperson_pin || restaurant.kitchenOnly) return workspace;
  return (
    <RestaurantPinProvider key={JSON.stringify([restaurant.connection.companyUrl, restaurant.connection.sessionId, restaurant.posProfile, restaurant.shift?.opening_entry])} profile={restaurant.profile}>
      {workspace}
    </RestaurantPinProvider>
  );
}
