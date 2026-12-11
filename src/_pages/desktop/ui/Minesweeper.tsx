"use client";

import { useEffect, useState } from "react";
import Win98WindowShell from "./Win98WindowShell";

const BOARD_SIZE = 8;
const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;
const MINE_COUNT = 10;
const MINES = new Set([3, 9, 14, 22, 27, 37, 42, 49, 54, 61]);

type GameStatus = "playing" | "won" | "lost";

const FACES: Record<GameStatus, string> = {
  playing: "🙂",
  won: "😎",
  lost: "😵",
};

function isBoardCoordinate(coordinate: number) {
  return coordinate >= 0 && coordinate < BOARD_SIZE;
}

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
      if (isBoardCoordinate(nextRow) && isBoardCoordinate(nextColumn)) {
        neighbors.push(nextRow * BOARD_SIZE + nextColumn);
      }
    }
  }

  return neighbors;
};

const getAdjacentMineCount = (index: number) =>
  getNeighbors(index).filter((neighbor) => MINES.has(neighbor)).length;

type CellState = {
  isOpen: boolean;
  isFlagged: boolean;
  showMine: boolean;
  adjacentMines: number;
};

function cellValue({ isOpen, isFlagged, showMine, adjacentMines }: CellState) {
  if (showMine) {
    return "✹";
  }

  if (isFlagged) {
    return "⚑";
  }

  return isOpen && adjacentMines > 0 ? adjacentMines : "";
}

function cellDescription({ isOpen, isFlagged, showMine, adjacentMines }: CellState) {
  if (showMine) {
    return "mine";
  }

  if (!isOpen) {
    return isFlagged ? "flagged" : "covered";
  }

  return adjacentMines ? `open, adjacent mines ${adjacentMines}` : "open, empty";
}

type MinesweeperProps = {
  onClose: () => void;
};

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
    const canRevealCell = status === "playing" && !flagged.has(index) && !opened.has(index);
    if (!canRevealCell) {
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
      const canRevealQueuedCell = current !== undefined
        && !nextOpened.has(current)
        && !MINES.has(current);
      if (!canRevealQueuedCell) {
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
    if (nextOpened.size === CELL_COUNT - MINE_COUNT) {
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

  const hasLost = status === "lost";
  const mineCounter = String(MINE_COUNT - flagged.size).padStart(3, "0");
  const timeCounter = String(seconds).padStart(3, "0");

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
      <div className="win98-menu-bar">
        <span><u>G</u>ame</span>
        <span><u>H</u>elp</span>
      </div>

      <div className="minesweeper-game">
        <div className="minesweeper-scoreboard">
          <span className="minesweeper-counter">{mineCounter}</span>
          <button
            type="button"
            className="minesweeper-face"
            onClick={reset}
            aria-label="New game"
          >
            {FACES[status]}
          </button>
          <span className="minesweeper-counter">{timeCounter}</span>
        </div>

        <div className="minesweeper-board" aria-label="Minesweeper board">
          {Array.from({ length: CELL_COUNT }, (_, index) => {
            const isOpen = opened.has(index);
            const isFlagged = flagged.has(index);
            const showMine = MINES.has(index) && (hasLost || isOpen);
            const adjacentMines = getAdjacentMineCount(index);
            const cell = { isOpen, isFlagged, showMine, adjacentMines };

            const openClass = isOpen ? "is-open" : "";
            const explodedClass = showMine && isOpen ? "is-exploded" : "";
            const visibleCount = isOpen ? adjacentMines : 0;
            const className = `minesweeper-cell ${openClass} ${explodedClass} minesweeper-value-${visibleCount}`;

            const row = Math.floor(index / BOARD_SIZE) + 1;
            const column = (index % BOARD_SIZE) + 1;
            const label = `Row ${row}, column ${column}, ${cellDescription(cell)}`;

            return (
              <button
                key={index}
                type="button"
                className={className}
                onClick={() => openCell(index)}
                onContextMenu={(event) => toggleFlag(event, index)}
                aria-label={label}
              >
                {cellValue(cell)}
              </button>
            );
          })}
        </div>

        <p className="minesweeper-help">Left-click to reveal · Right-click to flag</p>
      </div>
    </Win98WindowShell>
  );
}
