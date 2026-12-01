import { renderHook } from "@testing-library/react-native";
import type { PropsWithChildren } from "react";

import { RestaurantApiError } from "@/features/restaurant/api/restaurantClient";
import { RestaurantPinProvider, useRestaurantPin } from "@/features/restaurant/context/RestaurantPin";

const mockLock = jest.fn();
const mockSession = { name: "Waiter A", token: "verified", expiresAt: 0 };
jest.mock("@/features/pos/hooks/useSalespersonPin", () => ({
  useSalespersonPin: () => ({ lock: mockLock, session: mockSession }),
}));
jest.mock("@/features/pos/components/SalespersonPinLock", () => ({ SalespersonPinLock: () => null }));

function setup(everySale = false) {
  return renderHook(() => useRestaurantPin(true), {
    wrapper: ({ children }: PropsWithChildren) => (
      <RestaurantPinProvider profile={{ name: "Cafe", enable_salesperson_pin: true, require_pin_before_every_sale: everySale }}>
        {children}
      </RestaurantPinProvider>
    ),
  });
}

beforeEach(() => {
  mockLock.mockClear();
  mockSession.expiresAt = Date.now() + 60000;
});

it("sends verified identity, not the PIN, and only relocks per sale when configured", async () => {
  const first = await setup();
  expect(first.result.current.credentials()).toEqual({ salesperson: "Waiter A", salesperson_token: "verified" });
  first.result.current.completed();
  expect(mockLock).not.toHaveBeenCalled();
  const second = await setup(true);
  second.result.current.completed();
  expect(mockLock).toHaveBeenCalledTimes(1);
});

it("rejects expired credentials even if the app's expiry timer has not fired", async () => {
  const { result } = await setup();
  mockSession.expiresAt = Date.now() - 1;
  expect(() => result.current.credentials()).toThrow(/Verify your salesperson PIN/);
  expect(mockLock).toHaveBeenCalled();
});

it("relocks on a server PIN refusal but not on an ordinary network failure", async () => {
  const { result } = await setup();
  result.current.failed(new RestaurantApiError("Offline", { isConnection: true }));
  expect(mockLock).not.toHaveBeenCalled();
  result.current.failed(new RestaurantApiError("Expired", { code: "PIN_TOKEN_INVALID" }));
  expect(mockLock).toHaveBeenCalledTimes(1);
});

it("omits credentials for profiles that do not require a PIN", async () => {
  const { result } = await renderHook(() => useRestaurantPin(false));
  expect(result.current.credentials()).toEqual({});
});
