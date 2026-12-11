"use client";

import { createContext, useContext } from "react";
import type { desktopAppTitles } from "./shortcuts";

export type DesktopAppId = keyof typeof desktopAppTitles;
export type DesktopWindowId = DesktopAppId | "page";

export type OpenWindow = {
  id: DesktopWindowId;
  minimized: boolean;
};

export function bringToFront(windows: OpenWindow[], id: DesktopWindowId): OpenWindow[] {
  return [...windows.filter((entry) => entry.id !== id), { id, minimized: false }];
}

type DesktopWindows = {
  windows: OpenWindow[];
  activeWindowId: DesktopWindowId | undefined;
  activateWindow: (id: DesktopWindowId) => void;
  minimizeWindow: (id: DesktopWindowId) => void;
};

export const DesktopWindowsContext = createContext<DesktopWindows | null>(null);

export function useDesktopWindows() {
  const desktop = useContext(DesktopWindowsContext);

  if (!desktop) {
    throw new Error("Windows must be rendered inside the desktop.");
  }

  return desktop;
}
