"use client";

import { useEffect, useState } from "react";
import Win98WindowShell from "@/components/Win98WindowShell";

const BOARD_SIZE = 8;
const MINE_COUNT = 10;
const MINES = new Set([3, 9, 14, 22, 27, 37, 42, 49, 54, 61]);

type GameStatus = "playing" | "won" | "lost";

const FACES: Record<GameStatus, string> = { playing: "🙂", won: "😎", lost: "😵" };

function cellValue(showMine: boolean, flagged: boolean, open: boolean, adjacentMines: number) {
  if (showMine) {
    return "✹";
  }
  if (flagged) {
    return "⚑";
  }
  return open && adjacentMines > 0 ? adjacentMines : "";
}

type MinesweeperProps = {
  onClose: () => void;
};

const getNeighbors = (index: number) => {
  const row = Math.floor(index / BOARD_SIZE);
  const column = index % BOARD_SIZE;
  const neighbors: number[] = [];

  for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
    for (let columnOffset = -1; columnOffset <= 1; columnOffset += 1) {
      if (rowOffset === 0 && columnOffset === 0) {
        continue;
      }
      const nextRow = row + rowOffset;
      const nextColumn = column + columnOffset;
      if (
        nextRow >= 0 &&
        nextRow < BOARD_SIZE &&
        nextColumn >= 0 &&
        nextColumn < BOARD_SIZE
      ) {
        neighbors.push(nextRow * BOARD_SIZE + nextColumn);
      }
    }
  }

  return neighbors;
};

const getAdjacentMineCount = (index: number) =>
  getNeighbors(index).filter((neighbor) => MINES.has(neighbor)).length;

function cellDescription(open: boolean, flagged: boolean, visibleMine: boolean, count: number) {
  if (visibleMine) {
    return "mine";
  }
  if (!open) {
    return flagged ? "flagged" : "covered";
  }
  return count ? `open, adjacent mines ${count}` : "open, empty";
}

export default function Minesweeper({ onClose }: MinesweeperProps) {
  const [opened, setOpened] = useState<Set<number>>(() => new Set());
  const [flagged, setFlagged] = useState<Set<number>>(() => new Set());
  const [status, setStatus] = useState<GameStatus>("playing");
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (status !== "playing") {
      return;
    }
    const interval = window.setInterval(
      () => setSeconds((current) => Math.min(current + 1, 999)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [status]);

  const reset = () => {
    setOpened(new Set());
    setFlagged(new Set());
    setStatus("playing");
    setSeconds(0);
  };

  const openCell = (index: number) => {
    if (status !== "playing" || flagged.has(index) || opened.has(index)) {
      return;
    }

    if (MINES.has(index)) {
      setOpened((current) => new Set(current).add(index));
      setStatus("lost");
      return;
    }

    const nextOpened = new Set(opened);
    const queue = [index];

    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined || nextOpened.has(current) || MINES.has(current)) {
        continue;
      }
      nextOpened.add(current);
      if (getAdjacentMineCount(current) > 0) {
        continue;
      }
      for (const neighbor of getNeighbors(current)) {
        if (!nextOpened.has(neighbor) && !flagged.has(neighbor)) {
          queue.push(neighbor);
        }
      }
    }

    setOpened(nextOpened);
    if (nextOpened.size === BOARD_SIZE * BOARD_SIZE - MINE_COUNT) {
      setStatus("won");
    }
  };

  const toggleFlag = (event: React.MouseEvent, index: number) => {
    event.preventDefault();
    if (status !== "playing" || opened.has(index)) {
      return;
    }
    setFlagged((current) => {
      const next = new Set(current);
      if (next.delete(index)) {
        return next;
      }
      if (next.size < MINE_COUNT) {
        next.add(index);
      }
      return next;
    });
  };

  return (
    <Win98WindowShell
      windowId="minesweeper"
      title="Minesweeper"
      label="Minesweeper"
      titleIcon={<span aria-hidden="true" className="win98-mine-title-icon">✹</span>}
      className="win98-app-window win98-minesweeper-window"
      minWidth={244}
      minHeight={345}
      closeAction={{ onClick: onClose }}
    >
      <div className="win98-menu-bar"><span><u>G</u>ame</span><span><u>H</u>elp</span></div>
      <div className="minesweeper-game">
        <div className="minesweeper-scoreboard">
          <span className="minesweeper-counter">{String(MINE_COUNT - flagged.size).padStart(3, "0")}</span>
          <button
            type="button"
            className="minesweeper-face"
            onClick={reset}
            aria-label="New game"
          >
            {FACES[status]}
          </button>
          <span className="minesweeper-counter">{String(seconds).padStart(3, "0")}</span>
        </div>
        <div className="minesweeper-board" aria-label="Minesweeper board">
          {Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, index) => {
            const isOpen = opened.has(index);
            const isMine = MINES.has(index);
            const adjacentMines = getAdjacentMineCount(index);
            const showMine = isMine && (status === "lost" || isOpen);
            const description = cellDescription(isOpen, flagged.has(index), showMine, adjacentMines);
            const value = cellValue(showMine, flagged.has(index), isOpen, adjacentMines);

            return (
              <button
                key={index}
                type="button"
                className={`minesweeper-cell ${isOpen ? "is-open" : ""} ${showMine && isOpen ? "is-exploded" : ""} minesweeper-value-${isOpen ? adjacentMines : 0}`}
                onClick={() => openCell(index)}
                onContextMenu={(event) => toggleFlag(event, index)}
                aria-label={`Row ${Math.floor(index / BOARD_SIZE) + 1}, column ${(index % BOARD_SIZE) + 1}, ${description}`}
              >
                {value}
              </button>
            );
          })}
        </div>
        <p className="minesweeper-help">Left-click to reveal · Right-click to flag</p>
      </div>
    </Win98WindowShell>
  );
}
