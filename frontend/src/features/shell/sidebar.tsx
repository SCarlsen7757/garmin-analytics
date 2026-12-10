"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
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

/** The sidebar's saved state, and the measured topbar height that sticky headers use. */
export function useSidebar(initialSidebar?: SidebarState) {
  const [sidebar, setSidebar] = useState(initialSidebar);
  const [defaultSidebarCollapsed, setDefaultSidebarCollapsed] = useState<boolean>();
  const sidebarRef = useRef<HTMLDivElement>(null);
  const topbarRef = useRef<HTMLElement>(null);
  const sidebarCollapsed = sidebar ? sidebar === "collapsed" : defaultSidebarCollapsed;
  useEffect(() => {
    const sidebarElement = sidebarRef.current!;
    const topbar = topbarRef.current!;
    const root = document.documentElement;
    const observer = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        if (target === sidebarElement) {
          setDefaultSidebarCollapsed(isSidebarCollapsed(sidebarElement));
        } else {
          root.style.setProperty("--topbar-height", `${topbar.getBoundingClientRect().height}px`);
        }
      }
    });
    observer.observe(sidebarElement, { box: "border-box" });
    observer.observe(topbar, { box: "border-box" });
    return () => {
      observer.disconnect();
      root.style.removeProperty("--topbar-height");
    };
  }, []);
  function toggleSidebar() {
    const next = isSidebarCollapsed(sidebarRef.current!) ? "expanded" : "collapsed";
    setSidebar(next);
    document.cookie = `sidebar=${next}; path=/; max-age=31536000; samesite=lax`;
  }
  return { sidebar, sidebarCollapsed, sidebarRef, topbarRef, toggleSidebar };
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
  sidebarRef: RefObject<HTMLDivElement | null>;
  sidebarCollapsed?: boolean;
  onToggle: () => void;
  /** The route print, drawn down the sidebar behind the navigation. */
  sketch?: React.ReactNode;
}) {
  return (
    <div className="sidebar" id="primary-sidebar" ref={sidebarRef}>
      <Link href="/" className="brand" aria-label="Overview">
        <span className="brand-mark">
          <Activity size={25} strokeWidth={2.4} />
        </span>
      </Link>
      <nav aria-label="Main">
        {nav.map((n) => (
          <Link
            key={n.id}
            className={`nav-item ${page === n.id ? "active" : ""}`}
            href={n.id === "overview" ? "/" : `/${n.id}${queries[n.id] ?? ""}`}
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
