import {
	act,
	cleanup,
	renderHook,
	waitFor,
} from "@testing-library/react-native";
import { useLinkOptionLoader } from "@/features/pos/hooks/useLinkOptionLoader";
afterEach(async () => cleanup());

it("loads options only when the picker is open", async () => {
	const load = jest.fn(async () => [{ label: "Returns", value: "Returns" }]);
	const hook = await renderHook<ReturnType<typeof useLinkOptionLoader>, { open: boolean }>(
		({ open }) => useLinkOptionLoader(load, "ret", open),
		{ initialProps: { open: false } },
	);
	expect(load).not.toHaveBeenCalled();
	await hook.rerender({ open: true });
	await waitFor(() => expect(hook.result.current.options).toHaveLength(1));
	expect(load).toHaveBeenCalledWith("ret", expect.any(AbortSignal));
});
it("discards responses from previous searches", async () => {
	let resolveOld:
		| ((rows: { label: string; value: string }[]) => void)
		| undefined;
	const load = jest.fn((query: string) =>
		query === "old"
			? new Promise<{ label: string; value: string }[]>((resolve) => {
					resolveOld = resolve;
			  })
			: Promise.resolve([{ label: "Current", value: "current" }]),
	);
	const hook = await renderHook<ReturnType<typeof useLinkOptionLoader>, { query: string }>(
		({ query }) => useLinkOptionLoader(load, query, true),
		{ initialProps: { query: "old" } },
	);
	await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
	await hook.rerender({ query: "new" });
	await waitFor(() =>
		expect(hook.result.current.options[0]?.value).toBe("current"),
	);
	await act(async () => resolveOld?.([{ label: "Stale", value: "stale" }]));
	expect(hook.result.current.options[0]?.value).toBe("current");
});
it("exposes errors and retries with the same query", async () => {
	const load = jest
		.fn()
		.mockRejectedValueOnce(new Error("Reconnect to search"))
		.mockResolvedValueOnce([]);
	const hook = await renderHook(() => useLinkOptionLoader(load, "abc", true));
	await waitFor(() =>
		expect(hook.result.current.error).toBe("Reconnect to search"),
	);
	await act(async () => hook.result.current.retry());
	await waitFor(() => expect(hook.result.current.error).toBeNull());
	expect(load).toHaveBeenCalledTimes(2);
});
