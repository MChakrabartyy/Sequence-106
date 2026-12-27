// The market over a whole recording: where orders rested, and where the best
// prices were. Bids are blue, offers orange, and doubtful stretches striped.
import { useEffect, useRef } from 'react';
import type { History } from '../../shared/engine.ts';

export const COLUMNS = 300;
export const ROWS = 64;

/** Colours from white to full, one for each of the engine's ten shades. */
const ramp = ([r, g, b]: [number, number, number]) =>
  Array.from({ length: 10 }, (_, shade) => {
    const mix = 0.14 + (shade / 9) * 0.86;
    return [r, g, b].map((part) => Math.round(255 + (part - 255) * mix));
  });
const BIDS = ramp([26, 63, 214]);
const OFFERS = ramp([201, 65, 11]);

export function MarketMap({ history }: { history: History }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { columns, rows, low, high } = history;
  useEffect(() => {
    const context = canvas.current!.getContext('2d')!;
    const image = context.createImageData(columns.length, rows);
    image.data.fill(255);
    columns.forEach((column, x) => {
      for (let row = 0; row < rows; ++row) {
        const code = column.cells.charCodeAt(row);
        if (code === 46) continue;
        const colour = code >= 97 ? OFFERS[code - 97]! : BIDS[code - 48]!;
        image.data.set(colour, ((rows - 1 - row) * columns.length + x) * 4);
      }
    });
    context.putImageData(image, 0, 0);
  }, [columns, rows]);

  const from = Number(low);
  const range = Number(high) - from || 1;
  // A line that breaks where the book had no price.
  const path = (side: 'bid' | 'offer', trusted: boolean) => {
    let line = '';
    let drawing = false;
    columns.forEach((column, x) => {
      const price = column[side];
      if (price === null || column.trusted !== trusted) {
        drawing = false;
        return;
      }
      // Through the middle of the price's own band.
      const y = rows - ((Number(price) - from) / range) * rows - 0.5;
      line += drawing ? `V${y.toFixed(2)}H${x + 1}` : `M${x} ${y.toFixed(2)}H${x + 1}`;
      drawing = true;
    });
    return line;
  };
  return (
    <>
      <canvas ref={canvas} width={columns.length} height={rows} aria-hidden="true" />
      <svg viewBox={`0 0 ${columns.length} ${rows}`} preserveAspectRatio="none" aria-hidden="true">
        {(['bid', 'offer'] as const).map((side) => (
          <g key={side}>
            <path d={path(side, true)} />
            <path d={path(side, false)} className="believed" />
          </g>
        ))}
      </svg>
    </>
  );
}
