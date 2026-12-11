"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "react-feather";
import {
  desktopPageShortcuts,
  type DesktopAppId,
  type DesktopWindowId,
  useDesktopWindows,
} from "../model/desktop-windows";
import Win98Clock from "./Win98Clock";

const locationDisclaimer =
  "Your location is requested to load local weather visuals. This site rounds your coordinates to two decimal places and sends them to Open-Meteo without saving them. If your location is unavailable, it uses Prague weather.";

type HeaderProps = {
  tasks: { id: DesktopWindowId; title: string }[];
  onOpenPage: (href: string) => void;
};

type TaskbarPopup = "start" | "location";

export default function Header({ tasks, onOpenPage }: HeaderProps) {
  const { activeWindowId, activateWindow, minimizeWindow } = useDesktopWindows();

  const navigation = useRef<HTMLElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const locationButton = useRef<HTMLButtonElement>(null);

  const [popup, setPopup] = useState<TaskbarPopup | null>(null);
  const isStartOpen = popup === "start";
  const isLocationOpen = popup === "location";
  const startControls = isStartOpen ? "start-menu" : undefined;

  useEffect(() => {
    if (!popup) {
      return;
    }

    function dismissPopup(event: PointerEvent) {
      const isOutsideTaskbar = event.target instanceof Node
        && !navigation.current?.contains(event.target);
      if (isOutsideTaskbar) {
        setPopup(null);
      }
    }

    document.addEventListener("pointerdown", dismissPopup, true);
    return () => document.removeEventListener("pointerdown", dismissPopup, true);
  }, [popup]);

  function togglePopup(name: TaskbarPopup) {
    setPopup(popup === name ? null : name);
  }

  function closeMenu() {
    const trigger = isLocationOpen ? locationButton : startButton;
    setPopup(null);
    trigger.current?.focus();
  }

  const openApp = (id: DesktopAppId) => {
    activateWindow(id);
    document.getElementById(`${id}-window`)?.focus();
    setPopup(null);
  };

  function toggleTaskWindow(id: DesktopWindowId) {
    setPopup(null);

    if (activeWindowId === id) {
      minimizeWindow(id);
      return;
    }

    activateWindow(id);
  }

  return (
    <header className="win98-taskbar">
      <nav
        ref={navigation}
        className="win98-taskbar-navigation"
        aria-label="Taskbar"
        onKeyDown={(event) => {
          if (popup && event.key === "Escape") {
            closeMenu();
          }
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setPopup(null);
          }
        }}
      >
        <button
          type="button"
          ref={startButton}
          className="win98-taskbar-button win98-start-button"
          onClick={() => togglePopup("start")}
          aria-expanded={isStartOpen}
          aria-controls={startControls}
        >
          <span aria-hidden="true" className="win98-logo">
            <i />
            <i />
            <i />
            <i />
          </span>
          Start
        </button>

        {isStartOpen && (
          <div id="start-menu" className="win98-start-menu">
            <div className="win98-start-menu-banner" aria-hidden="true">
              <strong>My</strong>
              <span>Blog</span>
            </div>

            <div className="win98-start-menu-items">
              <button
                type="button"
                className="win98-start-menu-item"
                onClick={() => openApp("recent-posts")}
              >
                <span aria-hidden="true" className="win98-menu-folder" />
                <span>
                  <strong>Recent Posts</strong>
                  <small>Browse the latest blog entries</small>
                </span>
              </button>
              {desktopPageShortcuts.map(({ href, icon, title, description }) => (
                <Link
                  key={href}
                  href={href}
                  className="win98-start-menu-item"
                  onNavigate={() => {
                    onOpenPage(href);
                    setPopup(null);
                  }}
                >
                  <span aria-hidden="true" className={`win98-menu-${icon}`}>
                    {icon === "computer" && "▣"}
                  </span>
                  <span>
                    <strong>{title}</strong>
                    <small>{description}</small>
                  </span>
                </Link>
              ))}
              <div className="win98-start-menu-rule" />
              <button
                type="button"
                className="win98-start-menu-item"
                onClick={() => openApp("minesweeper")}
              >
                <span aria-hidden="true" className="win98-menu-app-icon win98-menu-mine">✹</span>
                <span>
                  <strong>Minesweeper</strong>
                  <small>Find the hidden mines</small>
                </span>
              </button>
              <button
                type="button"
                className="win98-start-menu-item"
                onClick={() => openApp("paint")}
              >
                <span aria-hidden="true" className="win98-menu-app-icon">🎨</span>
                <span>
                  <strong>Paint</strong>
                  <small>Draw something pixel-perfect</small>
                </span>
              </button>
              <div className="win98-start-menu-rule" />
              <button
                type="button"
                className="win98-start-menu-item"
                onClick={closeMenu}
              >
                <span aria-hidden="true" className="win98-menu-app-icon">⏻</span>
                <span><strong>Close Menu...</strong></span>
              </button>
            </div>
          </div>
        )}

        <span className="win98-taskbar-divider" aria-hidden="true" />
        <div className="win98-taskbar-windows" role="group" aria-label="Open windows">
          {tasks.map(({ id, title }) => {
            const isActive = activeWindowId === id;

            return (
              <button
                key={id}
                type="button"
                className="win98-taskbar-button win98-running-button"
                aria-controls={`${id}-window`}
                aria-pressed={isActive}
                title={title}
                onClick={() => toggleTaskWindow(id)}
              >
                <span className="truncate">{title}</span>
              </button>
            );
          })}
        </div>

        <div className="win98-location-notice">
          <button
            type="button"
            aria-label="Location usage disclaimer"
            ref={locationButton}
            aria-expanded={isLocationOpen}
            aria-controls="location-disclaimer"
            onClick={() => togglePopup("location")}
            className="win98-taskbar-button win98-warning-button"
          >
            <AlertTriangle aria-hidden="true" size={16} />
          </button>
          <div
            id="location-disclaimer"
            hidden={!isLocationOpen}
            className="win98-tooltip mb-2 w-72 p-3"
          >
            {locationDisclaimer}
          </div>
        </div>

        <Win98Clock />
      </nav>
    </header>
  );
}
