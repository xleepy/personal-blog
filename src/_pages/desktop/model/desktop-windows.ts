"use client";

import { createContext, useContext } from "react";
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
