import { act, renderHook } from "@testing-library/react-native";
import { AppState } from "react-native";
import { useMenu } from "@/features/restaurant/hooks/useMenu";

const mockGetMenu = jest.fn();
const mockRead = jest.fn();
const mockOn = jest.fn();
const mockConnection = {companyUrl:"https://test.invalid",sessionId:"test"};
let mockFocused = true;
jest.mock("expo-router", () => ({useIsFocused: () => mockFocused}));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant: () => ({connection:mockConnection,posProfile:"Cafe"}),
}));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({
  getMenu: (...args:unknown[]) => mockGetMenu(...args),
}));
jest.mock("@/features/restaurant/api/restaurantClient", () => ({
  restaurantWrite: (...args:unknown[]) => mockRead(...args),
  restaurantErrorCode: () => "", restaurantErrorMessage: () => "error",
}));
jest.mock("@/sync/frappeRealtimeClient", () => ({
  CONFIGURATION_EVENT:"config", frappeRealtimeClient:{bindSocket: (_url:string,_session:string,bind:Function) => bind({on:mockOn,off:jest.fn()})},
}));

it("refreshes even an unmapped menu for kitchen changes but not payment changes", async () => {
  mockGetMenu.mockClear().mockResolvedValue({items: []});
  mockOn.mockClear();
  const {unmount} = await renderHook(() => useMenu({serviceType:"Takeaway"}));
  const changed = mockOn.mock.calls.find(([event]) => event === "config")![1];
  await act(async () => changed({resource:"paymentModesChanged"}));
  expect(mockGetMenu).toHaveBeenCalledTimes(1);
  await act(async () => changed({resource:"restaurantConfigurationChanged"}));
  expect(mockGetMenu).toHaveBeenCalledTimes(2);
  await unmount();
  mockGetMenu.mockClear();
});

it("uses one menu and two bounded balance reads per catch-up, even without socket events", async () => {
  const previous = AppState.currentState;
  AppState.currentState = "active";
  jest.useFakeTimers();
  const balances = Object.fromEntries(Array.from({length:201},(_,i) => [String(i),1]));
  mockGetMenu.mockResolvedValue({items:[], stock_snapshot:{
    version:1,mapping_revision:"mapped",expires:Date.now()+60000,balances,items:{},
  }});
  mockRead.mockImplementation(async (_c,_method,{pool_ids}) => ({
    mapping_revision:"mapped",expires:Date.now()+60000,
    balances:Object.fromEntries(pool_ids.map((id:string) => [id,2])),
  }));
  try {
    const {result,rerender,unmount} = await renderHook(() => useMenu({serviceType:"Takeaway"}));
    await act(async () => {await jest.advanceTimersByTimeAsync(100);});
    const firstExpiry = result.current.menu!.stock_snapshot!.expires;
    await act(async () => {await jest.advanceTimersByTimeAsync(45000);});
    expect(mockGetMenu).toHaveBeenCalledTimes(1);
    expect(mockRead.mock.calls.map(call => call[2].pool_ids.length)).toEqual([200,1,200,1]);
    expect(result.current.menu!.stock_snapshot!.expires).toBeGreaterThan(firstExpiry);
    mockFocused = false;
    await rerender(undefined);
    await act(async () => {await jest.advanceTimersByTimeAsync(90000);});
    expect(mockRead).toHaveBeenCalledTimes(4);
    mockFocused = true;
    await rerender(undefined);
    await act(async () => {await jest.advanceTimersByTimeAsync(100);});
    expect(mockRead).toHaveBeenCalledTimes(6);
    expect(mockGetMenu).toHaveBeenCalledTimes(1);
    await unmount();
  } finally {mockFocused = true; AppState.currentState = previous; jest.useRealTimers();}
});
