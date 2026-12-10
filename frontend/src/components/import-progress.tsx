import { percentLabel } from "@/lib/format";

/**
 * A bar for the share of Garmin history imported. The bar carries the value for assistive technology; the visible
 * percentage is hidden from it, so a live region around the bar does not announce every change.
 */
export function ImportProgress({
  value,
  label,
}: {
  value: number | null | undefined;
  label: string;
}) {
  if (value == null) return null;
  return (
    <span className="import-progress">
      <progress max={1} value={value} aria-label={label} />
      <span aria-hidden="true">{percentLabel(value)}</span>
    </span>
  );
}
