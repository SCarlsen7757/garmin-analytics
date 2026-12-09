import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: { default: "Garmin Analytics", template: "%s | Garmin Analytics" },
  description: "Your running, sleep and health, in perspective.",
  other: { "text-scale": "scale" },
};
export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#141d24",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
