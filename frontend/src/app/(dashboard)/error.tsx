"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

// Keeps the sidebar and status banner usable when a page fails to render.
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert" className="notice">
      This page could not be shown.
      <Button size="sm" variant="ghost" onClick={() => retry()}>
        Retry
      </Button>
    </div>
  );
}
