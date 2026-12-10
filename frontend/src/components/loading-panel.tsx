"use client";

export function LoadingPanel({
  height = 280,
  wide = false,
  children = "Loading readings…",
}: {
  height?: number;
  wide?: boolean;
  children?: string;
}) {
  return (
    <div
      className={`panel loading-panel${wide ? " panel-wide" : ""}`}
      style={{ "--chart-height": `${height}px` } as React.CSSProperties}
      aria-busy="true"
    >
      <div className="chart-loading chart-placeholder">{children}</div>
    </div>
  );
}
