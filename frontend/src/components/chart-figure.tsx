"use client";
import { useId, useMemo, type ReactNode } from "react";
import { dateLabel } from "@/lib/dates";
import { countLabel, formatNumber } from "@/lib/format";

// The accessible frame around every chart: its description and the data tables behind it. Kept apart from the
// ECharts line and bar chart, so pages that only need the frame do not load that chart.
export type ChartTable = {
  name?: string;
  rowHeader: string;
  columns: { label: string; format?: (value: number) => string }[];
  rows: { label: string; date?: string; values: (number | null | undefined)[] }[];
};

const tableLimit = 60;
const hasReading = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value);

function describeTable(table: ChartTable) {
  const { rows, columns } = table;
  let first: string | undefined;
  let last: string | undefined;
  for (const { date } of rows) {
    if (!date) continue;
    if (!first || date < first) first = date;
    if (!last || date > last) last = date;
  }
  const dateRange =
    first && last
      ? `First date ${dateLabel(first)}, last date ${dateLabel(last)}.`
      : `First ${table.rowHeader.toLowerCase()} ${rows[0].label}, last ${table.rowHeader.toLowerCase()} ${rows.at(-1)?.label}.`;
  const ranges = columns.map(({ label, format = formatNumber }, index) => {
    let min = Infinity;
    let max = -Infinity;
    let missing = 0;
    for (const row of rows) {
      const value = row.values[index];
      if (hasReading(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      } else {
        missing++;
      }
    }
    return `${label}: ${missing} missing. Minimum ${min === Infinity ? "No reading" : format(min)}, maximum ${max === -Infinity ? "No reading" : format(max)}.`;
  });
  return [table.name, `${countLabel(rows.length, "point")}.`, dateRange, ...ranges]
    .filter(Boolean)
    .join(" ");
}

export function ChartFigure({
  title,
  tables,
  summary,
  children,
}: {
  title: string;
  tables: ChartTable[];
  summary?: string;
  children: ReactNode;
}) {
  const id = useId();
  const { short, description } = useMemo(() => {
    const short = tables.filter(({ rows }) => rows.length > 0 && rows.length <= tableLimit);
    const description = tables
      .filter(({ rows }) => rows.length > tableLimit)
      .map(describeTable)
      .join(" ");
    return { short, description };
  }, [tables]);
  return (
    <figure
      className="chart-figure"
      aria-label={title}
      aria-describedby={
        [summary && `${id}-caption`, description && `${id}-description`]
          .filter(Boolean)
          .join(" ") || undefined
      }
    >
      {summary && (
        <figcaption className="visually-hidden" id={`${id}-caption`}>
          {summary}
        </figcaption>
      )}
      {children}
      {description && (
        <p className="visually-hidden" id={`${id}-description`}>
          {description}
        </p>
      )}
      {short.length > 0 && (
        <details className="chart-data">
          <summary>Show data as table</summary>
          {short.map(({ name, rowHeader, columns, rows }, index) => (
            <div className="table-scroll" key={index}>
              <table>
                <caption>{name ? `${title} · ${name}` : title}</caption>
                <thead>
                  <tr>
                    <th scope="col">{rowHeader}</th>
                    {columns.map(({ label }) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ label, values }, index) => (
                    <tr key={index}>
                      <th scope="row">{label}</th>
                      {columns.map(({ label, format = formatNumber }, i) => (
                        <td key={label}>
                          {hasReading(values[i]) ? format(values[i]) : "No reading"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </details>
      )}
    </figure>
  );
}
