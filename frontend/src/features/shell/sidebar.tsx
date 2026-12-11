"use client";
import Link from "next/link";
import { useCallback, useRef, useState, type RefCallback } from "react";
import {
  Activity,
  Footprints,
  Heart,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Server,
} from "lucide-react";
import { navViewTitles } from "@/lib/views";

export type SidebarState = "collapsed" | "expanded";

export const nav = [
  { id: "overview", name: navViewTitles.overview, icon: LayoutDashboard },
  { id: "running", name: navViewTitles.running, icon: Footprints },
  { id: "sleep", name: navViewTitles.sleep, icon: Moon },
  { id: "health", name: navViewTitles.health, icon: Heart },
  { id: "explorer", name: navViewTitles.explorer, icon: SlidersHorizontal },
  { id: "system", name: navViewTitles.system, icon: Server },
];

// CSS controls the no-cookie layout. Read its state for the toggle.
function isSidebarCollapsed(element: HTMLDivElement) {
  return getComputedStyle(element).getPropertyValue("--sidebar-collapsed").trim() === "1";
}

/** The sidebar's saved state, and whether CSS has collapsed it for the window's width. */
export function useSidebar(initialSidebar?: SidebarState) {
  const [sidebar, setSidebar] = useState(initialSidebar);
  const [defaultSidebarCollapsed, setDefaultSidebarCollapsed] = useState<boolean>();
  const element = useRef<HTMLDivElement>(null);
  const sidebarCollapsed = sidebar ? sidebar === "collapsed" : defaultSidebarCollapsed;
  // Follows the CSS collapse for as long as the sidebar is mounted.
  const sidebarRef = useCallback((sidebarElement: HTMLDivElement) => {
    element.current = sidebarElement;
    const observer = new ResizeObserver(() =>
      setDefaultSidebarCollapsed(isSidebarCollapsed(sidebarElement)),
    );
    observer.observe(sidebarElement, { box: "border-box" });
    return () => {
      observer.disconnect();
      element.current = null;
    };
  }, []);
  function toggleSidebar() {
    if (!element.current) return;
    const next = isSidebarCollapsed(element.current) ? "expanded" : "collapsed";
    setSidebar(next);
    document.cookie = `sidebar=${next}; path=/; max-age=31536000; samesite=lax`;
  }
  return { sidebar, sidebarCollapsed, sidebarRef, toggleSidebar };
}

export function Sidebar({
  page,
  queries,
  sidebarRef,
  sidebarCollapsed,
  onToggle,
  sketch,
}: {
  page: string;
  /** Filters each link carries, by view. */
  queries: Record<string, string>;
  sidebarRef: RefCallback<HTMLDivElement>;
  sidebarCollapsed?: boolean;
  onToggle: () => void;
  /** The route print, drawn down the sidebar behind the navigation. */
  sketch?: React.ReactNode;
}) {
  return (
    <div className="sidebar" id="primary-sidebar" ref={sidebarRef}>
      <Link href={`/${queries.overview ?? ""}`} className="brand" aria-label="Overview">
        <span className="brand-mark">
          <Activity size={25} strokeWidth={2.4} />
        </span>
      </Link>
      <nav aria-label="Main">
        {nav.map((n) => (
          <Link
            key={n.id}
            className={`nav-item ${page === n.id ? "active" : ""}`}
            href={`/${n.id === "overview" ? "" : n.id}${queries[n.id] ?? ""}`}
            aria-current={page === n.id ? "page" : undefined}
            title={n.name}
          >
            <n.icon size={19} />
            <span className="nav-label">{n.name}</span>
          </Link>
        ))}
      </nav>
      {sketch}
      <button
        type="button"
        className="nav-item sidebar-toggle"
        onClick={onToggle}
        aria-label="Collapse sidebar"
        title="Collapse sidebar"
        aria-expanded={sidebarCollapsed === undefined ? undefined : !sidebarCollapsed}
        aria-controls="primary-sidebar"
      >
        <PanelLeftOpen className="sidebar-open-icon" size={19} />
        <PanelLeftClose className="sidebar-close-icon" size={19} />
        <span>Collapse</span>
      </button>
    </div>
  );
}
