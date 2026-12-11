"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Header from "./Header";
import Minesweeper from "./Minesweeper";
import Paint from "./Paint";
import RecentPostsExplorer, { type RecentPost } from "./RecentPostsExplorer";
import {
  desktopAppTitles,
  desktopPageShortcuts,
  DesktopWindowsContext,
  type DesktopAppId,
  type DesktopWindowId,
  type OpenWindow,
} from "../model/desktop-windows";

const taskbarOrder: DesktopWindowId[] = ["recent-posts", "page", "minesweeper", "paint"];

type DesktopState = {
  pathname: string;
  windows: OpenWindow[];
};

export default function Desktop({ posts, children }: { posts: RecentPost[]; children: ReactNode }) {
  const pathname = usePathname().replace(/\/$/, "") || "/";
  const shortcutTitle = desktopPageShortcuts.find(({ href }) => href === pathname)?.title;
  const pageTitle = shortcutTitle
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
  const previousActiveId = useRef(activeWindowId);
  useEffect(() => {
    const previousId = previousActiveId.current;
    previousActiveId.current = activeWindowId;

    if (previousId === activeWindowId) {
      return;
    }

    const previousWindow = document.getElementById(`${previousId}-window`);
    const shouldReturnFocusToTaskbar = previousId && (!previousWindow || previousWindow.hidden);
    if (shouldReturnFocusToTaskbar) {
      const taskButton = document.querySelector<HTMLElement>(
        `.win98-taskbar [aria-controls="${previousId}-window"]`,
      );
      const startButton = document.querySelector<HTMLElement>(".win98-start-button");
      (taskButton ?? startButton)?.focus();
      return;
    }

    const activeWindow = document.getElementById(`${activeWindowId}-window`);
    if (activeWindow && !activeWindow.contains(document.activeElement)) {
      activeWindow.focus({ preventScroll: true });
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

  const explorerWindow = windows.find(({ id }) => id === "recent-posts");
  const isExplorerVisible = Boolean(explorerWindow && !explorerWindow.minimized);
  const hasMinesweeperWindow = windows.some(({ id }) => id === "minesweeper");
  const hasPaintWindow = windows.some(({ id }) => id === "paint");

  const tasks = taskbarOrder.flatMap((id) => {
    const isOpen = windows.some((window) => window.id === id);
    if (!isOpen) {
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
            aria-expanded={isExplorerVisible}
          >
            <span aria-hidden="true" className="win98-folder-icon">
              <span />
            </span>
            <span className="win98-shortcut-label">Recent Posts</span>
          </button>

          {desktopPageShortcuts.map(({ href, icon, title }) => {
            const ariaCurrent = pathname === href ? "page" : undefined;

            return (
              <Link
                key={href}
                href={href}
                className="win98-desktop-shortcut"
                aria-current={ariaCurrent}
                onNavigate={() => restorePage(href)}
              >
                <span aria-hidden="true" className={`win98-${icon}-icon`}>
                  <span />
                </span>
                <span className="win98-shortcut-label">{title}</span>
              </Link>
            );
          })}
        </div>

        {explorerWindow && (
          <RecentPostsExplorer
            posts={posts}
            onClose={() => closeWindow("recent-posts")}
            onOpenPost={restorePage}
          />
        )}
        {children}
        {hasMinesweeperWindow && (
          <Minesweeper onClose={() => closeWindow("minesweeper")} />
        )}
        {hasPaintWindow && (
          <Paint onClose={() => closeWindow("paint")} />
        )}
      </main>
      <Header tasks={tasks} onOpenPage={restorePage} />
    </DesktopWindowsContext>
  );
}
