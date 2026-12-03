import { createContext, type PropsWithChildren, useContext } from "react";

import { SalespersonPinLock } from "@/features/pos/components/SalespersonPinLock";
import { useSalespersonPin } from "@/features/pos/hooks/useSalespersonPin";
import { restaurantErrorCode } from "@/features/restaurant/api/restaurantClient";
import type { RestaurantProfile } from "@/features/restaurant/types";

type PinControl = {
  credentials: () => { salesperson?: string; salesperson_token?: string };
  completed: () => void;
  failed: (error: unknown) => void;
};
const PinContext = createContext<PinControl | null>(null);
const noPin: PinControl = { credentials: () => ({}), completed: () => {}, failed: () => {} };

export function useRestaurantPin(required?: boolean): PinControl {
  const control = useContext(PinContext);
  if (required && !control) throw new Error("Restaurant PIN verification is unavailable.");
  return control ?? noPin;
}

/** The layout keys this in-memory identity by login, selling profile and shift. */
export function RestaurantPinProvider({ children, profile }: PropsWithChildren<{ profile: RestaurantProfile }>) {
  const pin = useSalespersonPin();
  const control: PinControl = {
    credentials() {
      if (!pin.session || pin.session.expiresAt <= Date.now()) {
        pin.lock();
        throw new Error("Verify your salesperson PIN before placing an order or taking payment.");
      }
      return { salesperson: pin.session.name, salesperson_token: pin.session.token };
    },
    completed() {
      if (profile.require_pin_before_every_sale) pin.lock();
    },
    failed(error) {
      if (["PIN_TOKEN_REQUIRED", "PIN_TOKEN_INVALID", "SALESPERSON_REQUIRED", "INVALID_SALESPERSON"].includes(restaurantErrorCode(error) ?? "")) pin.lock();
    },
  };
  return (
    <PinContext.Provider value={control}>
      {children}
      {!pin.session && <SalespersonPinLock visible error={pin.error} isVerifying={pin.isVerifying}
        posProfile={profile.name} pinUsers={profile.pin_users}
        onVerify={(person, digits) => pin.verify(profile.name, person, digits)} />}
    </PinContext.Provider>
  );
}
