import { render } from "@testing-library/react-native";
import { RestaurantMoreScreen } from "@/features/restaurant/screens/RestaurantMoreScreen";
const mockRedirect = jest.fn();
jest.mock("expo-router", () => ({ Redirect: (props: unknown) => { mockRedirect(props); return null; } }));
it("keeps old restaurant profile links on the shared profile route", async () => {
  await render(<RestaurantMoreScreen />);
  expect(mockRedirect).toHaveBeenCalledWith({ href: "/profile" });
});
