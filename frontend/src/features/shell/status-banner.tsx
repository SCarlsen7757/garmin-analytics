"use client";
import Link from "next/link";
import { useState } from "react";
import { OctagonAlert, Radio, RefreshCw, TriangleAlert } from "lucide-react";
import { ImportProgress } from "@/components/import-progress";
import { Button } from "@/components/ui/button";
import type { ShellBanner } from "./sync-banner";

// The label block leading the band: an import is live news, the rest say how urgent they are.
const kickers = {
  info: { Icon: Radio, label: "Live" },
  warning: { Icon: TriangleAlert, label: "Attention" },
  error: { Icon: OctagonAlert, label: "Alert" },
};

/**
 * The service, Garmin and import message, a solid band across the top of the page, coloured by severity. It
 * is not a live region: the announcer below speaks each condition once, so polls and progress do not repeat it.
 */
export function StatusBanner({
  banner,
  titleId,
  onRetry,
  onSync,
}: {
  banner: ShellBanner;
  titleId: string;
  onRetry: () => void;
  onSync: () => void;
}) {
  const { Icon, label } = kickers[banner.severity];
  return (
    <div className="status-banner" data-severity={banner.severity}>
      <div className="status-banner-inner">
        <p className="status-banner-kicker">
          <Icon size={16} strokeWidth={2.5} aria-hidden="true" />
          {label}
        </p>
        <div className="status-banner-copy">
          <p className="status-banner-title" id={titleId}>
            {banner.title}
          </p>
          <p className="status-banner-detail">
            {banner.detail}
            {banner.limitedSources.length > 0 && (
              <>
                {` Unavailable from Garmin: ${banner.limitedSources.join(", ")}. `}
                <Link href="/system#data-availability">See data availability</Link>
              </>
            )}
          </p>
          <ImportProgress value={banner.progress} label="Garmin history imported" />
        </div>
        {banner.action && (
          <div className="status-banner-action">
            {banner.action === "retry" ? (
              <Button variant="outline" size="sm" onClick={onRetry}>
                <RefreshCw size={14} aria-hidden="true" />
                Retry
              </Button>
            ) : banner.action === "sync" ? (
              <Button variant="outline" size="sm" onClick={onSync}>
                <RefreshCw size={14} aria-hidden="true" />
                {banner.kind === "stale" ? "Sync now" : "Retry sync"}
              </Button>
            ) : (
              <Button variant="outline" size="sm" asChild>
                <Link href="/system">Open System</Link>
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Two live regions that stay mounted, so a message added to them is announced. Each condition is spoken once, when
 * it begins: errors as an alert, everything else politely.
 */
export function BannerAnnouncer({ banner }: { banner: ShellBanner | null }) {
  const [spoken, setSpoken] = useState<Pick<ShellBanner, "kind" | "severity"> & { text: string }>();
  if (spoken?.kind !== banner?.kind)
    setSpoken(
      banner
        ? {
            kind: banner.kind,
            severity: banner.severity,
            text: `${banner.title}. ${banner.detail}`,
          }
        : undefined,
    );
  return (
    <>
      <div className="visually-hidden" role="status">
        {spoken && spoken.severity !== "error" ? spoken.text : null}
      </div>
      <div className="visually-hidden" role="alert">
        {spoken?.severity === "error" ? spoken.text : null}
      </div>
    </>
  );
}
