"use client";
import { useEffect } from "react";
import "./globals.css";

// Replaces the root layout when it fails, so it renders its own document with the app's styles.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <html lang="en">
      <body>
        <title>Garmin Analytics</title>
        <main className="page-main">
          <div role="alert" className="notice">
            Garmin Analytics could not be shown.
            <button type="button" className="button-outline" onClick={() => retry()}>
              Retry
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
