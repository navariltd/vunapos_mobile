import { useEffect, useState } from "react";

import { restaurantRawWrite } from "@/features/restaurant/api/restaurantClient";
import { useAppSession } from "@/features/auth/AppSessionProvider";

/** The signed-in Frappe user id (their email), or null until it loads. */
export function useSignedInUser(): string | null {
  const { companyUrl, sessionId } = useAppSession();
  const [user, setUser] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!companyUrl || !sessionId) return;
    restaurantRawWrite<string>({ companyUrl, sessionId }, "frappe.auth.get_logged_user")
      .then((value) => {
        if (active && typeof value === "string") setUser(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [companyUrl, sessionId]);

  return user;
}
