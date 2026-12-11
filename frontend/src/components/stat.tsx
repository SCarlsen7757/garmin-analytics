import { Activity } from "lucide-react";
import type { DisplayKind } from "@/lib/api";
import { displayLabel, showsUnit } from "@/lib/format";
import StatTrend from "@/components/stat-trend";

/** A headline reading with its label and icon, and optionally a small trend behind it. */
export function Stat({
  label,
  value,
  unit,
  display = "number",
  note,
  icon: Icon = Activity,
  tone = "green",
  trend,
}: {
  label: string;
  value?: number | null;
  unit: string;
  display?: DisplayKind;
  note?: string;
  icon?: typeof Activity;
  tone?: string;
  trend?: { metric: string; end?: string; rollingTotal?: number };
}) {
  return (
    <div className="stat-card">
      {trend && <StatTrend {...trend} tone={tone} />}
      <span className={`stat-icon ${tone}`} aria-hidden="true">
        <Icon size={20} />
      </span>
      {/* The value shows above its label, while the DOM keeps the label first. */}
      <div className="stat-body">
        <div className="stat-label">{label}</div>
        <div className="stat-value">
          {displayLabel(value, display, unit)}
          {showsUnit(display) && <small>{unit}</small>}
        </div>
        {note && <div className="stat-note">{note}</div>}
      </div>
    </div>
  );
}
