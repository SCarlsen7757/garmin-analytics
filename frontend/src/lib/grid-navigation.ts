import type { KeyboardEvent } from "react";

// Only handle an arrow when its date-ordered target exists, so it can still scroll at the edges.
export function moveInGrid(
  event: KeyboardEvent<HTMLElement>,
  offsets: Partial<Record<string, number>>,
) {
  const offset = offsets[event.key];
  if (
    typeof offset !== "number" ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;

  const cells = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(".calendar-day"),
  );
  const index = cells.findIndex((cell) => cell === event.target);
  const next = cells[index + offset];
  if (index < 0 || !next) return;

  event.preventDefault();
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest", inline: "nearest" });
}
