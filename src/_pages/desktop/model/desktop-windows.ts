"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { desktopAppTitles } from "./shortcuts";

export type DesktopAppId = keyof typeof desktopAppTitles;
export type DesktopWindowId = DesktopAppId | "page";

export type WindowState = {
  minimized: boolean;
  maximized: boolean;
};

export type OpenWindow = WindowState & { id: DesktopWindowId };

export function bringToFront(windows: OpenWindow[], id: DesktopWindowId): OpenWindow[] {
  const maximized = windows.find((entry) => entry.id === id)?.maximized ?? false;
  return [...windows.filter((entry) => entry.id !== id), { id, minimized: false, maximized }];
}

export function useDesktopCovered(windows: OpenWindow[]) {
  const maximizedId = windows.find(({ maximized, minimized }) => maximized && !minimized)?.id;
  const [covered, setCovered] = useState(false);

  useEffect(() => {
    if (!maximizedId) {
      return;
    }

    const panel = document.getElementById(`${maximizedId}-window`);
    const taskbar = document.querySelector(".win98-taskbar");
    if (!panel || !taskbar) {
      return;
    }

    // The window scrolls with the desktop. The background and taskbar stay fixed.
    const measure = () => {
      const bounds = panel.getBoundingClientRect();
      const fullWidth = bounds.left <= 0 && bounds.right >= document.documentElement.clientWidth;
      setCovered(fullWidth && bounds.top <= 0 && bounds.bottom >= taskbar.getBoundingClientRect().top);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(taskbar);
    window.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", measure);
    };
  }, [maximizedId]);

  return Boolean(maximizedId) && covered;
}

type DesktopWindows = {
  windows: OpenWindow[];
  activeWindowId: DesktopWindowId | undefined;
  activateWindow: (id: DesktopWindowId) => void;
  updateWindow: (id: DesktopWindowId, changes: Partial<WindowState>) => void;
};

export const DesktopWindowsContext = createContext<DesktopWindows | null>(null);

export function useDesktopWindows() {
  const desktop = useContext(DesktopWindowsContext);

  if (!desktop) {
    throw new Error("Windows must be rendered inside the desktop.");
  }

  return desktop;
}
