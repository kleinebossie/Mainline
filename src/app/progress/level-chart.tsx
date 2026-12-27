"use client";

import { useState, type PointerEvent } from "react";

const WIDTH = 640;
const HEIGHT = 160;
const PAD = { top: 16, right: 8, bottom: 8, left: 8 };
/** A flat start should look flat, so the axis never zooms in further than this. */
const MIN_SPAN = 200;

/** The rating of the puzzles Mainline picks, after every fresh puzzle. One line, one hue. */
export function LevelChart({ levels }: { levels: readonly number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const latest = levels.at(-1);
  if (latest === undefined) {
    return (
      <p className="leading-relaxed text-graphite">
        Solve a few puzzles and your level shows up here.
      </p>
    );
  }

  const solved = levels.length - 1;
  const low = Math.min(...levels);
  const high = Math.max(...levels);
  const middle = (low + high) / 2;
  const span = Math.max(MIN_SPAN, high - low);
  const x = (index: number) =>
    PAD.left + (index / Math.max(1, solved)) * (WIDTH - PAD.left - PAD.right);
  const y = (level: number) =>
    PAD.top + (0.5 - (level - middle) / span) * (HEIGHT - PAD.top - PAD.bottom);
  const point = hover ?? solved;

  function track(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    setHover(Math.round(Math.min(1, Math.max(0, share)) * solved));
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="leading-relaxed text-graphite">
        <span className="mr-2 font-serif text-3xl font-semibold tabular-nums text-ink">
          {levels[point]}
        </span>
        {hover !== null
          ? `after ${point} ${point === 1 ? "puzzle" : "puzzles"}`
          : "It moves with every new puzzle and sets how hard the next ones are."}
      </p>
      {solved >= 5 && (
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={`Puzzle level from ${levels[0]} to ${latest} over ${solved} puzzles`}
          className="h-auto w-full touch-pan-y"
          onPointerMove={track}
          onPointerLeave={() => setHover(null)}
        >
          <line
            x1={PAD.left}
            x2={WIDTH - PAD.right}
            y1={y(levels[0]!)}
            y2={y(levels[0]!)}
            className="stroke-line"
            strokeWidth={1}
          />
          <polyline
            points={levels.map((l, i) => `${x(i)},${y(l)}`).join(" ")}
            fill="none"
            className="stroke-evergreen"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {hover !== null && (
            <line
              x1={x(point)}
              x2={x(point)}
              y1={0}
              y2={HEIGHT}
              className="stroke-graphite"
              strokeWidth={1}
            />
          )}
          <circle
            cx={x(point)}
            cy={y(levels[point]!)}
            r={5}
            className="fill-evergreen stroke-paper"
            strokeWidth={2}
          />
        </svg>
      )}
      {solved >= 5 && (
        <p className="flex justify-between text-sm tabular-nums text-graphite">
          <span>Start: {levels[0]}</span>
          <span>{solved} puzzles later</span>
        </p>
      )}
    </div>
  );
}
