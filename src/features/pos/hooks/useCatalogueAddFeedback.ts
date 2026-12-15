import { useCallback, useEffect, useRef, useState } from "react";

/** Visual feedback only: never delays cart updates or disables repeated taps. */
export function useCatalogueAddFeedback() {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const pending = timers.current;
    return () => {
      mounted.current = false;
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);
  const begin = useCallback((code: string) => {
    const started = Date.now();
    setCounts(current => ({ ...current, [code]: (current[code] || 0) + 1 }));
    let finished = false;
    return () => {
      if (finished || !mounted.current) return;
      finished = true;
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        if (!mounted.current) return;
        setCounts(current => {
          const next = { ...current };
          if (next[code] > 1) next[code] -= 1;
          else delete next[code];
          return next;
        });
      }, Math.max(0, 300 - (Date.now() - started)));
      timers.current.add(timer);
    };
  }, []);
  return { counts, begin };
}
