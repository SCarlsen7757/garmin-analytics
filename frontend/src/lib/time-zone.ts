"use client";
import { useQuery } from "@tanstack/react-query";
import { queries } from "./queries";

export function useTimeZoneConfig() {
  return useQuery(queries.config());
}

/* The backend's TZ decides calendar days, so clock times are shown in that zone too.
   Undefined until loaded, which Intl treats as the browser's own zone. */
export function useTimeZone() {
  return useTimeZoneConfig().data?.timeZone;
}

/* Short label for the zone, e.g. "Europe/Copenhagen" → "Copenhagen". */
export function zoneLabel(timeZone?: string) {
  return timeZone ? (timeZone.split("/").pop() ?? timeZone).replaceAll("_", " ") : "local";
}
