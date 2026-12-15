import type { PanelSlot } from "@/components/insight-group";

// Each insight panel's height and whether it spans both columns, shared by the panels and their loading skeleton.
export const sleepLayout = {
  windows: { height: 400 },
  weekdays: { height: 400 },
  stages: {},
  stressSleep: {},
  distribution: { wide: true },
} satisfies Record<string, PanelSlot>;

export const healthLayout = {
  hrvHr: {},
  sleepBattery: {},
  stressBattery: {},
  calories: {},
  steps: { wide: true },
  hrvSpread: { height: 320, wide: true },
  hrvBalance: {},
  hrvAfterRun: {},
} satisfies Record<string, PanelSlot>;
