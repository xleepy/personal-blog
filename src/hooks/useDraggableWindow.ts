"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { fitWindow, resizeWindow, type WindowRect } from "./windowBounds";

type DraggableWindowOptions = {
  minWidth?: number;
  minHeight?: number;
  initialHeight?: CSSProperties["height"];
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
}: DraggableWindowOptions = {}) {
  const windowRef = useRef<HTMLElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [action, setAction] = useState<Gesture["action"]>();
  const [preferred, setPreferred] = useState<WindowRect>();
  const [desktop, setDesktop] = useState<DOMRect>();
  const positioned = !!preferred;

  useEffect(() => {
    const area = windowRef.current?.parentElement;
    if (!positioned || !area) {
      return;
    }
    const observer = new ResizeObserver(() => setDesktop(area.getBoundingClientRect()));
    observer.observe(area);
    return () => observer.disconnect();
  }, [positioned]);

  function begin(event: PointerEvent<HTMLElement>, action: Gesture["action"]) {
    const element = windowRef.current;
    const area = element?.parentElement;
    if (!element || !area || gesture.current || event.button !== 0) {
      return;
    }
    if ((event.target as Element).closest(".win98-titlebar-actions")) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = area.getBoundingClientRect();
    const { left, top, width, height } = element.getBoundingClientRect();
    const rect = fitWindow({ left: left - bounds.left, top: top - bounds.top, width, height }, bounds);
    gesture.current = { action, pointerId: event.pointerId, x: event.clientX, y: event.clientY, rect };
    setDesktop(bounds);
    setAction(action);
  }

  function move(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!desktop || !drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    const rect = fitWindow(drag.rect, desktop);
    if (drag.action === "resize") {
      setPreferred(resizeWindow(rect, { x, y }, desktop, { width: minWidth, height: minHeight }));
      return;
    }
    setPreferred(fitWindow({ ...rect, left: rect.left + x, top: rect.top + y }, desktop));
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (gesture.current?.pointerId === event.pointerId) {
      gesture.current = null;
      setAction(undefined);
    }
  }

  const pointerEvents = { onPointerMove: move, onLostPointerCapture: finish };
  let windowStyle: CSSProperties = { height: initialHeight };
  if (preferred && desktop) {
    windowStyle = {
      ...fitWindow(preferred, desktop),
      position: "absolute",
      transform: "none",
      maxHeight: "100%",
    };
  }

  return {
    windowRef,
    windowStyle,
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
    },
  };
}
