"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { fitWindow, resizeWindow, type WindowRect } from "./windowBounds";

type DraggableWindowOptions = {
  minWidth?: number;
  minHeight?: number;
  initialHeight?: CSSProperties["height"];
  maximized?: boolean;
};

type Gesture = {
  action: "move" | "resize";
  pointerId: number;
  x: number;
  y: number;
  rect: WindowRect;
};

export function useDraggableWindow({
  minWidth = 280,
  minHeight = 180,
  initialHeight,
  maximized = false,
}: DraggableWindowOptions = {}) {
  const windowRef = useRef<HTMLElement>(null);
  const gestureRef = useRef<Gesture | null>(null);

  const [action, setAction] = useState<Gesture["action"]>();
  const [preferredRect, setPreferredRect] = useState<WindowRect>();
  const [desktopBounds, setDesktopBounds] = useState<DOMRect>();

  const hasPreferredPosition = Boolean(preferredRect);

  useEffect(() => {
    const desktopArea = windowRef.current?.parentElement;
    if (!hasPreferredPosition || !desktopArea) {
      return;
    }

    const observer = new ResizeObserver(() => setDesktopBounds(desktopArea.getBoundingClientRect()));
    observer.observe(desktopArea);

    return () => observer.disconnect();
  }, [hasPreferredPosition]);

  function begin(event: PointerEvent<HTMLElement>, action: Gesture["action"]) {
    const windowElement = windowRef.current;
    const desktopArea = windowElement?.parentElement;
    if (!windowElement || !desktopArea) {
      return;
    }

    const canStartGesture = !maximized && !gestureRef.current
      && event.button === 0
      && !(event.target as Element).closest(".win98-titlebar-actions");
    if (!canStartGesture) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const bounds = desktopArea.getBoundingClientRect();
    const { left, top, width, height } = windowElement.getBoundingClientRect();
    const relativeRect = {
      left: left - bounds.left,
      top: top - bounds.top,
      width,
      height,
    };
    const startingRect = fitWindow(relativeRect, bounds);

    gestureRef.current = {
      action,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      rect: startingRect,
    };
    setDesktopBounds(bounds);
    setAction(action);
  }

  function move(event: PointerEvent<HTMLElement>) {
    const gesture = gestureRef.current;
    const canUpdateGesture = desktopBounds && gesture && gesture.pointerId === event.pointerId;
    if (!canUpdateGesture) {
      return;
    }

    const delta = { x: event.clientX - gesture.x, y: event.clientY - gesture.y };
    const startingRect = fitWindow(gesture.rect, desktopBounds);

    if (gesture.action === "resize") {
      const minimumSize = { width: minWidth, height: minHeight };
      setPreferredRect(resizeWindow(startingRect, delta, desktopBounds, minimumSize));
      return;
    }

    const movedRect = {
      ...startingRect,
      left: startingRect.left + delta.x,
      top: startingRect.top + delta.y,
    };
    setPreferredRect(fitWindow(movedRect, desktopBounds));
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (gestureRef.current?.pointerId === event.pointerId) {
      gestureRef.current = null;
      setAction(undefined);
    }
  }

  let windowStyle: CSSProperties = { height: initialHeight };
  if (maximized) {
    windowStyle = {
      position: "absolute",
      inset: 0,
      width: "100%",
      height: "100%",
      maxHeight: "100%",
      transform: "none",
    };
  } else if (preferredRect && desktopBounds) {
    windowStyle = {
      ...fitWindow(preferredRect, desktopBounds),
      position: "absolute",
      transform: "none",
      maxHeight: "100%",
    };
  }

  const pointerEvents = { onPointerMove: move, onLostPointerCapture: finish };

  return {
    windowRef,
    windowStyle,
    gestureActive: action !== undefined,
    resizeHandleProps: {
      ...pointerEvents,
      onPointerDown: (event: PointerEvent<HTMLElement>) => begin(event, "resize"),
      className: "win98-resize-handle",
      "aria-hidden": true,
    },
    titlebarProps: {
      ...pointerEvents,
      onPointerDown: (event: PointerEvent<HTMLElement>) => begin(event, "move"),
      className: `win98-titlebar${action === "move" ? " is-dragging" : ""}`,
      style: maximized ? { cursor: "default" } : undefined,
    },
  };
}
