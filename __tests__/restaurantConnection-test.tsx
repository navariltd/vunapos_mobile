import {renderHook} from "@testing-library/react-native";
import {RestaurantProvider, useRestaurant} from "@/features/restaurant/context/RestaurantContext";

let mockSession = "first";
let mockWarehouse = "Pantry";
const mockReload = jest.fn();
jest.mock("@/features/auth/AppSessionProvider", () => ({
  useAppSession: () => ({companyUrl:"https://example.invalid",sessionId:mockSession}),
}));
jest.mock("@/sync/PosBootstrapSnapshot", () => ({
  useRootPosBootstrapSnapshot: () => ({
    data:{pos_profile:{pos_mode:"Restaurant",name:"Cafe",warehouse:mockWarehouse}},reload:mockReload,
  }),
}));
jest.mock("@/features/restaurant/hooks/useServerClockSync", () => ({useServerClockSync:jest.fn()}));
jest.mock("@/features/restaurant/state/draftJournal", () => ({restaurantDraftJournal:jest.fn()}));

it("updates profile data without reconnecting, but replaces the connection on a new session",async () => {
  const {result,rerender} = await renderHook(() => useRestaurant(),{wrapper:RestaurantProvider});
  const first = result.current.connection;
  mockWarehouse = "Kitchen";
  await rerender(undefined);
  expect(result.current.profile.warehouse).toBe("Kitchen");
  expect(result.current.connection).toBe(first);
  mockSession = "second";
  await rerender(undefined);
  expect(result.current.connection).not.toBe(first);
});
