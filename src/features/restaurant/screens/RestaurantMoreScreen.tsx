import { Redirect } from "expo-router";

/** Keep existing links valid; account settings have one shared full-screen route. */
export function RestaurantMoreScreen() {
  return <Redirect href="/profile" />;
}
