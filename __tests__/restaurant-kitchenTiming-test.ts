import { cardTiming, duration, elapsed } from "@/features/restaurant/logic/kitchenTiming";
import type { KitchenTicketDTO } from "@/features/restaurant/types";

const now = new Date("2026-12-01T09:21:00Z");
const timing = {
  sent_at: "2026-12-01T11:59:00+03:00", finished_at: "2026-12-01T12:10:00+03:00",
  current: { stage: "preparation", since: "2026-12-01T12:01:00+03:00" },
};
const card = (status: string) => cardTiming({ status, timing } as KitchenTicketDTO, now);

it("measures the active stage independently of the device time zone", () => {
  expect(card("Preparing")).toEqual({ text: "Preparing · 20m", late: true });
});
it.each(["Served", "Completed", "Cancelled"])("freezes %s tickets at the recorded finish", status => {
  expect(card(status)).toEqual({ text: "Total · 11m", late: false });
});
it("does not invent a time for missing or malformed timestamps", () => {
  expect(duration(elapsed(null, now.toISOString()))).toBe("Time not recorded");
  expect(elapsed("invalid", now.toISOString())).toBeNull();
});
