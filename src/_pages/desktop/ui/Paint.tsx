"use client";

import { useRef, useState } from "react";
import Win98WindowShell from "./Win98WindowShell";

const COLORS = [
  "#000000", "#808080", "#800000", "#808000", "#008000", "#008080", "#000080", "#800080",
  "#ffffff", "#c0c0c0", "#ff0000", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff",
];
const BRUSH_SIZES = [2, 4, 8, 14];

function selectedClass(isSelected: boolean) {
  return isSelected ? "is-active" : "";
}

type PaintProps = {
  onClose: () => void;
};

export default function Paint({ onClose }: PaintProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingPointerId = useRef<number | null>(null);
  const lastPointRef = useRef({ x: 0, y: 0 });

  const [color, setColor] = useState("#000000");
  const [brushSize, setBrushSize] = useState(4);

  const getPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return { x: 0, y: 0 };
    }

    const bounds = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * canvas.width,
      y: ((event.clientY - bounds.top) / bounds.height) * canvas.height,
    };
  };

  const startDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const canStartStroke = canvas && context && drawingPointerId.current === null && event.button === 0;
    if (!canStartStroke) {
      return;
    }

    canvas.setPointerCapture(event.pointerId);
    drawingPointerId.current = event.pointerId;

    const point = getPoint(event);
    lastPointRef.current = point;

    context.beginPath();
    context.arc(point.x, point.y, brushSize / 2, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
  };

  const draw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || drawingPointerId.current !== event.pointerId) {
      return;
    }

    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }

    const point = getPoint(event);
    const previousPoint = lastPointRef.current;

    context.beginPath();
    context.moveTo(previousPoint.x, previousPoint.y);
    context.lineTo(point.x, point.y);
    context.strokeStyle = color;
    context.lineWidth = brushSize;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke();

    lastPointRef.current = point;
  };

  const stopDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingPointerId.current === event.pointerId) {
      drawingPointerId.current = null;
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");

    if (canvas && context) {
      context.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  return (
    <Win98WindowShell
      windowId="paint"
      title="untitled - Paint"
      label="Paint"
      titleIcon={<span aria-hidden="true">🎨</span>}
      className="win98-app-window win98-paint-window"
      maximizable
      minWidth={480}
      minHeight={360}
      closeAction={{ onClick: onClose }}
    >
      <div className="win98-menu-bar">
        <span><u>F</u>ile</span>
        <span><u>E</u>dit</span>
        <span><u>V</u>iew</span>
        <span><u>I</u>mage</span>
        <span><u>O</u>ptions</span>
        <span><u>H</u>elp</span>
      </div>

      <div className="paint-workspace">
        <aside className="paint-tools" aria-label="Paint tools">
          {BRUSH_SIZES.map((size) => {
            const isSelected = brushSize === size;

            return (
              <button
                key={size}
                type="button"
                className={`paint-tool ${selectedClass(isSelected)}`}
                onClick={() => setBrushSize(size)}
                aria-label={`${size} pixel brush`}
                aria-pressed={isSelected}
              >
                <span style={{ width: size, height: size }} />
              </button>
            );
          })}

          <button type="button" className="paint-clear-button" onClick={clearCanvas}>Clear</button>
        </aside>

        <div className="paint-canvas-scroll">
          <canvas
            ref={canvasRef}
            width={720}
            height={420}
            className="paint-canvas"
            onPointerDown={startDrawing}
            onPointerMove={draw}
            onLostPointerCapture={stopDrawing}
            aria-label="Drawing canvas"
          />
        </div>
      </div>

      <div className="paint-palette-bar">
        <div
          className="paint-current-color"
          style={{ backgroundColor: color }}
          aria-label={`Current color ${color}`}
        />
        <div className="paint-palette" aria-label="Color palette">
          {COLORS.map((paletteColor) => {
            const isSelected = color === paletteColor;

            return (
              <button
                key={paletteColor}
                type="button"
                style={{ backgroundColor: paletteColor }}
                className={selectedClass(isSelected)}
                onClick={() => setColor(paletteColor)}
                aria-label={`Use color ${paletteColor}`}
                aria-pressed={isSelected}
              />
            );
          })}
        </div>
      </div>
    </Win98WindowShell>
  );
}
