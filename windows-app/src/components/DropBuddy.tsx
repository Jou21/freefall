import React from "react";
import type { BuddyState } from "../lib/types";

interface DropBuddyProps {
  state: BuddyState;
  size?: number;
  micLevel?: number;
  rings?: number;
  showShadow?: boolean;
}

/**
 * Exact SVG recreation of macOS `DropShape` + `BuddyView`:
 * 28x28 coordinate box, tangent hotspot tip at (3, 3), circle center (16, 16) r = 9,
 * diagonal highlight ellipse, crisp white 1.6px border, and per-state glyphs / rings.
 */
export const DropBuddy: React.FC<DropBuddyProps> = ({
  state,
  size = 28,
  micLevel = 0.45,
  rings = 2,
  showShadow = true,
}) => {
  const gradId = React.useId();
  const clipId = React.useId();

  const colors =
    state === "waiting" || state === "paused"
      ? ["#FFBB2E", "#F2A600", "#D48A00"]
      : state === "error"
      ? ["#FF5577", "#E3365A", "#C42245"]
      : ["#FF8F61", "#FF6233", "#E34A1C"];

  // Exact SVG path for DropShape: M 3,3 L 18.43,7.34 A 9,9 0 1,1 7.34,18.43 Z
  const dropPath = "M 3 3 L 18.43 7.34 A 9 9 0 1 1 7.34 18.43 Z";

  const ringColor =
    state === "waiting" || state === "paused"
      ? "rgba(242, 166, 0, 0.45)"
      : state === "done"
      ? "rgba(31, 169, 113, 0.45)"
      : "rgba(255, 98, 51, 0.42)";

  return (
    <div
      style={{
        position: "relative",
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        animation: "ff-breath 3.6s ease-in-out infinite",
        flexShrink: 0,
      }}
    >
      {/* Concentric listening / pulse rings centered at (16/28, 16/28) */}
      {(state === "listening" || rings > 0) &&
        state !== "thinking" &&
        state !== "error" &&
        Array.from({ length: rings }).map((_, i) => {
          const ringDiameter = size * (1.25 + i * 0.55 + (state === "listening" ? micLevel * 0.35 : 0));
          return (
            <span
              key={i}
              style={{
                position: "absolute",
                left: `${(16 / 28) * 100}%`,
                top: `${(16 / 28) * 100}%`,
                width: ringDiameter,
                height: ringDiameter,
                marginLeft: -ringDiameter / 2,
                marginTop: -ringDiameter / 2,
                borderRadius: "50%",
                border: `${Math.max(1.2, size * 0.04)}px solid ${ringColor}`,
                opacity: Math.max(0.18, 0.52 - i * 0.16),
                pointerEvents: "none",
                animation:
                  state === "listening"
                    ? `ff-pulse-ring ${1.8 + i * 0.45}s ease-out infinite`
                    : undefined,
              }}
            />
          );
        })}

      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        style={{
          overflow: "visible",
          filter: showShadow
            ? `drop-shadow(0 ${Math.max(2, size * 0.12)}px ${Math.max(4, size * 0.2)}px rgba(255, 98, 51, 0.42))`
            : undefined,
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={colors[0]} />
            <stop offset="50%" stopColor={colors[1]} />
            <stop offset="100%" stopColor={colors[2]} />
          </linearGradient>
          <clipPath id={clipId}>
            <path d={dropPath} />
          </clipPath>
        </defs>

        <path d={dropPath} fill={`url(#${gradId})`} />

        {/* Thinking shimmer band */}
        {state === "thinking" && (
          <g clipPath={`url(#${clipId})`}>
            <rect
              x="-8"
              y="-10"
              width="12"
              height="48"
              fill="rgba(255,255,255,0.45)"
              style={{ animation: "ff-shimmer 1.1s linear infinite" }}
            />
          </g>
        )}

        {/* Specular highlight */}
        <ellipse
          cx="12.5"
          cy="12.5"
          rx="4.2"
          ry="2.6"
          transform="rotate(-45 12.5 12.5)"
          fill="rgba(255, 255, 255, 0.34)"
        />

        {/* Crisp white outer stroke */}
        <path
          d={dropPath}
          fill="none"
          stroke="rgba(255, 255, 255, 0.96)"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />

        {/* State glyphs */}
        {(state === "paused" || state === "waiting") && (
          <g fill="#FFFFFF">
            <rect x="13.2" y="12.5" width="2.1" height="7" rx="0.8" />
            <rect x="16.7" y="12.5" width="2.1" height="7" rx="0.8" />
          </g>
        )}
        {state === "error" && (
          <text
            x="16"
            y="19.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="10"
            fontWeight="800"
          >
            !
          </text>
        )}
        {state === "done" && (
          <path
            d="M 12.3 16.1 L 14.8 18.6 L 19.7 13.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </div>
  );
};

export const DropMark: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <DropBuddy state="idle" size={size} rings={0} showShadow={false} />
);

export const CornerBrackets: React.FC<{
  width: number;
  height: number;
  color?: string;
}> = ({ width, height, color = "#FF6233" }) => {
  const l = 16;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ pointerEvents: "none", overflow: "visible" }}
    >
      <path
        d={`M ${l} 1 H 1 V ${l} M ${width - l} 1 H ${width - 1} V ${l} M 1 ${height - l} V ${height - 1} H ${l} M ${width - l} ${height - 1} H ${width - 1} V ${height - l}`}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="square"
      />
    </svg>
  );
};
