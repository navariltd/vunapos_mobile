import { renderHook } from "@testing-library/react-native";
import { useHistoryPages } from "@/features/pos/hooks/useHistoryPages";
const first = { invoices: [{ name: "A", doctype: "Sales Invoice" }], has_more: true };
const second = { invoices: [{ name: "A", doctype: "Sales Invoice" }, { name: "B", doctype: "Sales Invoice" }], has_more: false };
it("retains rows while fetching, appends once and resets when filters change", async () => {
  const hook = await renderHook(({ scope, start, page }: { scope: string; start: number; page: typeof first | null }) => useHistoryPages(scope, start, page), { initialProps: { scope: "profile-one", start: 0, page: first } });
  await hook.rerender({ scope: "profile-one", start: 25, page: null });
  expect(hook.result.current.data?.invoices).toEqual(first.invoices);
  expect(hook.result.current.loadedStart).toBe(0);
  await hook.rerender({ scope: "profile-one", start: 25, page: second });
  expect(hook.result.current.data?.invoices.map(row => row.name)).toEqual(["A", "B"]);
  expect(hook.result.current.data?.has_more).toBe(false);
  await hook.rerender({ scope: "profile-two", start: 0, page: null });
  expect(hook.result.current.data).toBeNull();
});
it("replaces the collection on refresh from page zero", async () => {
  const hook = await renderHook(({ start, page }: { start: number; page: typeof first }) => useHistoryPages("scope", start, page), { initialProps: { start: 0, page: first } });
  await hook.rerender({ start: 25, page: second });
  await hook.rerender({ start: 0, page: first });
  expect(hook.result.current.data?.invoices).toEqual(first.invoices);
});
