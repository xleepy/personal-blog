"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Header from "@/components/Header";
import Minesweeper from "@/components/Minesweeper";
import Paint from "@/components/Paint";
import RecentPostsExplorer, { type RecentPost } from "@/components/RecentPostsExplorer";
import {
  desktopAppTitles,
  desktopPageShortcuts,
  DesktopWindowsContext,
  type DesktopAppId,
  type DesktopWindowId,
  type OpenWindow,
} from "@/components/desktop-windows";

const taskbarOrder: DesktopWindowId[] = ["recent-posts", "page", "minesweeper", "paint"];

type DesktopState = {
  pathname: string;
  windows: OpenWindow[];
};

export default function Desktop({ posts, children }: { posts: RecentPost[]; children: ReactNode }) {
  const pathname = usePathname().replace(/\/$/, "") || "/";
  const pageTitle = desktopPageShortcuts.find(({ href }) => href === pathname)?.title
    ?? posts.find((post) => `/${post.path}` === pathname)?.title;

  const [desktop, setDesktop] = useState<DesktopState>(() => ({
    pathname,
    windows: pageTitle ? [{ id: "page", minimized: false }] : [],
  }));
  let { windows } = desktop;

  // Navigating to a document opens it in front while leaving desktop apps in place.
  if (pathname !== desktop.pathname) {
    const apps = windows.filter(({ id }) => id !== "page");
    windows = pageTitle ? [...apps, { id: "page", minimized: false }] : apps;
    setDesktop({ pathname, windows });
  }

  const activeWindowId = windows.findLast(({ minimized }) => !minimized)?.id;

  const previousActive = useRef(activeWindowId);
  useEffect(() => {
    const previous = previousActive.current;
    previousActive.current = activeWindowId;
    if (previous === activeWindowId) {
      return;
    }
    const previousWindow = document.getElementById(`${previous}-window`);
    if (previous && (!previousWindow || previousWindow.hidden)) {
      const task = document.querySelector<HTMLElement>(`.win98-taskbar [aria-controls="${previous}-window"]`);
      const start = document.querySelector<HTMLElement>(".win98-start-button");
      (task ?? start)?.focus();
      return;
    }
    const active = document.getElementById(`${activeWindowId}-window`);
    if (active && !active.contains(document.activeElement)) {
      active.focus({ preventScroll: true });
    }
  }, [activeWindowId, pathname]);

  const activateWindow = (id: DesktopWindowId) => {
    if (activeWindowId === id) {
      return;
    }
    setDesktop((current) => ({
      ...current,
      windows: [...current.windows.filter((entry) => entry.id !== id), { id, minimized: false }],
    }));
  };

  const minimizeWindow = (id: DesktopWindowId) => {
    setDesktop((current) => ({
      ...current,
      windows: current.windows.map((entry) => entry.id === id ? { ...entry, minimized: true } : entry),
    }));
  };

  const closeWindow = (id: DesktopAppId) => {
    setDesktop((current) => ({
      ...current,
      windows: current.windows.filter((entry) => entry.id !== id),
    }));
  };

  const restorePage = (href: string) => {
    if (pathname === href && pageTitle) {
      activateWindow("page");
    }
  };

  const explorer = windows.find(({ id }) => id === "recent-posts");
  const tasks = taskbarOrder.flatMap((id) => {
    if (!windows.some((entry) => entry.id === id)) {
      return [];
    }
    const title = id === "page" ? pageTitle : desktopAppTitles[id];
    return title ? [{ id, title }] : [];
  });

  return (
    <DesktopWindowsContext value={{ windows, activeWindowId, activateWindow, minimizeWindow }}>
      <main className="win98-desktop-area" aria-label="Blog desktop">
        <div className="win98-desktop-icons">
          <button
            type="button"
            className="win98-desktop-shortcut"
            onClick={() => activateWindow("recent-posts")}
            aria-expanded={Boolean(explorer && !explorer.minimized)}
          >
            <span aria-hidden="true" className="win98-folder-icon"><span /></span>
            <span className="win98-shortcut-label">Recent Posts</span>
          </button>
          {desktopPageShortcuts.map(({ href, icon, title }) => (
            <Link
              key={href}
              href={href}
              className="win98-desktop-shortcut"
              aria-current={pathname === href ? "page" : undefined}
              onNavigate={() => restorePage(href)}
            >
              <span aria-hidden="true" className={`win98-${icon}-icon`}><span /></span>
              <span className="win98-shortcut-label">{title}</span>
            </Link>
          ))}
        </div>
        {explorer && (
          <RecentPostsExplorer
            posts={posts}
            onClose={() => closeWindow("recent-posts")}
            onOpenPost={restorePage}
          />
        )}
        {children}
        {windows.some(({ id }) => id === "minesweeper") && (
          <Minesweeper onClose={() => closeWindow("minesweeper")} />
        )}
        {windows.some(({ id }) => id === "paint") && (
          <Paint onClose={() => closeWindow("paint")} />
        )}
      </main>
      <Header tasks={tasks} onOpenPage={restorePage} />
    </DesktopWindowsContext>
  );
}
