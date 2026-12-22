import { act, renderHook } from "@testing-library/react-native";
import { View } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { useValidationScroll } from "@/components/forms/useValidationScroll";

it("scrolls to the measured content position and safely ignores missing targets", async () => {
  const frame = jest.spyOn(globalThis, "requestAnimationFrame").mockImplementation(callback => { callback(0); return 1; });
  const scrollTo = jest.fn();
  const { result } = await renderHook(() => useValidationScroll());
  try {
    result.current.scrollRef.current = { getInnerViewNode: () => 42, scrollTo } as unknown as KeyboardAwareScrollViewRef;
    const measureLayout = jest.fn((_node, success) => success(0, 500));
    result.current.targetRef("outputs")({ measureLayout } as unknown as View);
    await act(() => result.current.reveal("outputs"));
    expect(measureLayout.mock.calls[0][0]).toBe(42);
    expect(scrollTo).toHaveBeenCalledWith({ y:488, animated:true });
    await act(() => result.current.reveal("missing"));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  } finally { frame.mockRestore(); }
});
