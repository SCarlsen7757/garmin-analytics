import { useEffect, useState, useSyncExternalStore } from "react";

const GAP = 3;
const COARSE = "(pointer: coarse)";

const subscribeCoarse = (notify: () => void) => {
  const query = matchMedia(COARSE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

// Touch targets are at least 24px under a coarse pointer, otherwise 12px.
function useCellSize() {
  const coarse = useSyncExternalStore(
    subscribeCoarse,
    () => matchMedia(COARSE).matches,
    () => false,
  );
  return coarse ? 24 : 12;
}

// Number of square columns (minimum cell size, GAP px apart) that fit the
// observed element's width after reserving `reserved` px for labels. `minCell`
// raises the minimum cell size for grids that want larger squares.
export function useFitColumns<T extends HTMLElement = HTMLDivElement>(reserved = 0, minCell = 0) {
  const [element, setElement] = useState<T | null>(null);
  const [fit, setFit] = useState(0);
  const cell = Math.max(useCellSize(), minCell);
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setFit(Math.max(0, Math.floor((entry.contentRect.width - reserved + GAP) / (cell + GAP)))),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, reserved, cell]);
  return [setElement, element, fit] as const;
}
