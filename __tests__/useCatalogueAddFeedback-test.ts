import { act, renderHook } from "@testing-library/react-native";
import { useCatalogueAddFeedback } from "@/features/pos/hooks/useCatalogueAddFeedback";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("keeps fast feedback visible without delaying completion", async () => {
  const { result, unmount } = await renderHook(useCatalogueAddFeedback);
  let finish!: () => void;
  await act(() => { finish = result.current.begin("F61"); finish(); });
  expect(result.current.counts.F61).toBe(1);
  await act(() => jest.advanceTimersByTime(300));
  expect(result.current.counts.F61).toBeUndefined();
  await unmount();
});

it("tracks overlapping adds independently and clears timers on unmount", async () => {
  const { result, unmount } = await renderHook(useCatalogueAddFeedback);
  let first!: () => void;
  let second!: () => void;
  await act(() => { first = result.current.begin("F61"); second = result.current.begin("F61"); });
  await act(() => { first(); jest.advanceTimersByTime(300); });
  expect(result.current.counts.F61).toBe(1);
  await act(() => second());
  const clear = jest.spyOn(globalThis, "clearTimeout");
  await unmount();
  expect(clear).toHaveBeenCalled();
  clear.mockRestore();
});
