"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { City } from "@/widgets/city";
import Header from "./Header";
import Minesweeper from "./Minesweeper";
import Paint from "./Paint";
import RecentPostsExplorer, { type RecentPost } from "./RecentPostsExplorer";
import {
  bringToFront,
  DesktopWindowsContext,
  type DesktopAppId,
  type DesktopWindowId,
  type OpenWindow,
  type WindowState,
} from "../model/desktop-windows";
import { desktopAppTitles, desktopPageShortcuts, postsHref } from "../model/shortcuts";

const taskbarOrder: DesktopWindowId[] = ["recent-posts", "page", "minesweeper", "paint"];

type DesktopState = {
  pathname: string;
  windows: OpenWindow[];
};

function navigateDesktop(previous: DesktopState, pathname: string, pageTitle?: string): DesktopState {
  const apps = previous.windows.filter(({ id }) => id !== "page");
  if (pathname === postsHref) {
    return { pathname, windows: bringToFront(apps, "recent-posts") };
  }
  if (pageTitle) {
    return { pathname, windows: bringToFront(apps, "page") };
  }
  if (previous.pathname === postsHref) {
    return { pathname, windows: apps.filter(({ id }) => id !== "recent-posts") };
  }
  return { pathname, windows: apps };
}

export default function Desktop({ posts, children }: { posts: RecentPost[]; children: ReactNode }) {
  const rawPath = usePathname();
  const pathname = rawPath.replace(/\/index\.html$|\.html$|\/$/, "") || "/";
  const shortcutTitle = desktopPageShortcuts.find(({ href }) => href === pathname)?.title;
  const pageTitle = shortcutTitle
    ?? posts.find((post) => `/${post.path}` === pathname)?.title;

  // Match the exported HTML on the first render, then clean up the address without reloading.
  useEffect(() => {
    if (!rawPath.endsWith(".html") || (!pageTitle && pathname !== "/")) {
      return;
    }
    const url = new URL(window.location.href);
    if (url.pathname.endsWith(rawPath)) {
      url.pathname = url.pathname.slice(0, -rawPath.length) + pathname;
      window.history.replaceState(null, "", url);
    }
  }, [rawPath, pathname, pageTitle]);

  const [desktop, setDesktop] = useState(() =>
    navigateDesktop({ pathname: "/", windows: [] }, pathname, pageTitle),
  );

  if (pathname !== desktop.pathname) {
    setDesktop(navigateDesktop(desktop, pathname, pageTitle));
  }

  const { windows } = desktop;
  const desktopCovered = windows.some(({ maximized, minimized }) => maximized && !minimized);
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
      windows: bringToFront(current.windows, id),
    }));
  };

  const updateWindow = (id: DesktopWindowId, changes: Partial<WindowState>) => {
    setDesktop((current) => ({
      ...current,
      windows: current.windows.map((entry) => entry.id === id ? { ...entry, ...changes } : entry),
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

  function openShortcut(href: string, event: { preventDefault(): void }) {
    // Keep an open document (including its running timer) mounted behind the explorer.
    if (href === postsHref && pageTitle) {
      event.preventDefault();
      activateWindow("recent-posts");
      return;
    }
    restorePage(href);
  }

  const explorerWindow = windows.find(({ id }) => id === "recent-posts");
  const closeExplorer = pathname === postsHref
    ? { href: "/" }
    : { onClick: () => closeWindow("recent-posts") };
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
    <DesktopWindowsContext value={{ windows, activeWindowId, activateWindow, updateWindow }}>
      <main className="win98-desktop-area" aria-label="Blog desktop">
        <div className="win98-desktop-icons">
          {desktopPageShortcuts.map(({ href, icon, title }) => {
            const ariaCurrent = pathname === href ? "page" : undefined;

            return (
              <Link
                key={href}
                href={href}
                className="win98-desktop-shortcut"
                aria-current={ariaCurrent}
                onNavigate={(event) => openShortcut(href, event)}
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
            closeAction={closeExplorer}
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
      <Header tasks={tasks} onOpenPage={openShortcut} />
      <City covered={desktopCovered} />
    </DesktopWindowsContext>
  );
}
