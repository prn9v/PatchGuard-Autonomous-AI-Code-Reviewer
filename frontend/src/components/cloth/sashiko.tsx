import { type ReactNode, useId } from "react";
import { cn } from "@/lib/utils";

interface Motif {
  width: number;
  height: number;
  drawing: ReactNode;
}

/** Traditional sashiko patterns. Each is one repeat, and every line is a running stitch. */
const MOTIFS = {
  /** Seven treasures: overlapping circles. */
  shippo: {
    width: 40,
    height: 40,
    drawing: (
      <>
        <circle cx="20" cy="20" r="20" />
        <circle cx="0" cy="0" r="20" />
        <circle cx="40" cy="0" r="20" />
        <circle cx="0" cy="40" r="20" />
        <circle cx="40" cy="40" r="20" />
      </>
    ),
  },
  /** Hemp leaf. */
  asanoha: {
    width: 48,
    height: 84,
    drawing: (
      <path d="M0 0L24 14L48 0M24 14V42M0 0V28L24 42L48 28V0M0 28L24 14L48 28M0 56L24 42L48 56M24 42V70M0 56V84L24 70L48 84V56M0 56L24 70L48 56M0 28V56M48 28V56M0 28L16 42L0 56M48 28L32 42L48 56" />
    ),
  },
  /** Blue ocean waves. */
  seigaiha: {
    width: 48,
    height: 24,
    drawing: (
      <>
        {[24, 16, 8].map((radius) => (
          <path
            key={radius}
            d={`M${24 - radius} 24a${radius} ${radius} 0 0 1 ${2 * radius} 0M${-radius} 12a${radius} ${radius} 0 0 1 ${2 * radius} 0M${48 - radius} 12a${radius} ${radius} 0 0 1 ${2 * radius} 0`}
          />
        ))}
      </>
    ),
  },
  /** Linked diamonds. */
  hishi: { width: 48, height: 32, drawing: <path d="M24 0L48 16L24 32L0 16ZM24 8L36 16L24 24L12 16Z" /> },
  /** Fishing nets. */
  amime: { width: 40, height: 40, drawing: <path d="M0 0C20 10 20 30 0 40M40 0C20 10 20 30 40 40M20 -20C0 -10 0 10 20 20C40 10 40 -10 20 -20M20 20C0 30 0 50 20 60C40 50 40 30 20 20" /> },
  /** Linked crosses. */
  juji: { width: 32, height: 32, drawing: <path d="M8 2V14M2 8H14M24 18V30M18 24H30" /> },
  /** Nested measuring boxes. */
  masu: { width: 40, height: 40, drawing: <path d="M2 2H38V38H2ZM9 9H31V31H9ZM16 16H24V24H16Z" /> },
  /** Arrow feathers. */
  yabane: { width: 32, height: 28, drawing: <path d="M0 0V28M16 0V28M32 0V28M0 0L16 14L32 0M0 14L16 28L32 14" /> },
} satisfies Record<string, Motif>;

export type SashikoMotif = keyof typeof MOTIFS;

export function Sashiko({ motif, scale = 1, className }: { motif: SashikoMotif; scale?: number; className?: string }) {
  const id = useId();
  const { width, height, drawing } = MOTIFS[motif];
  return (
    <svg aria-hidden className={cn("pointer-events-none", className)}>
      <pattern id={id} width={width} height={height} patternUnits="userSpaceOnUse" patternTransform={`scale(${scale})`}>
        <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeDasharray="4 3">
          {drawing}
        </g>
      </pattern>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
