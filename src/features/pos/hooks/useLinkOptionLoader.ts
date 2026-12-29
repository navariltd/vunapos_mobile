import { useEffect, useState } from "react";
import type { PosCheckoutLinkOption } from "./useCheckoutLinkOptions";

export type LinkOptionLoader = (
	query: string,
	signal: AbortSignal,
) => Promise<PosCheckoutLinkOption[]>;

/** Supply a domain-specific, permission-scoped search to the shared Link picker. */
export function useLinkOptionLoader(
	load: LinkOptionLoader | undefined,
	query: string,
	enabled: boolean,
) {
	const [attempt, retry] = useState(0);
	const [result, setResult] = useState<{
		load: LinkOptionLoader;
		query: string;
		attempt: number;
		options: PosCheckoutLinkOption[];
		error: string | null;
	}>();
	useEffect(() => {
		if (!load || !enabled) return;
		const controller = new AbortController();
		const timer = setTimeout(() => {
			void load(query, controller.signal)
				.then((options) => {
					if (!controller.signal.aborted)
						setResult({ load, query, attempt, options, error: null });
				})
				.catch((error) => {
					if (!controller.signal.aborted)
						setResult({
							load,
							query,
							attempt,
							options: [],
							error:
								error instanceof Error
									? error.message
									: "Could not load options.",
						});
				});
		}, 250);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [load, query, enabled, attempt]);
	const current =
		result?.load === load &&
		result?.query === query &&
		result?.attempt === attempt
			? result
			: undefined;
	return {
		options: current?.options || [],
		error: current?.error,
		isLoading: enabled && !!load && !current,
		retry: () => retry((value) => value + 1),
	};
}
