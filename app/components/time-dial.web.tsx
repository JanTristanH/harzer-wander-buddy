import { useTheme } from '@/hooks/use-theme';
import React, { useRef, useState } from "react";
import {
  dialAngle,
  dialFollowMinutes,
  dialStartMinutes,
  dialTrail,
  dialMinutesLabel,
  snapDialMinutes,
  TIME_DIAL_MIN,
  TIME_DIAL_MAX,
} from "@/lib/time-dial";

type Props = {
  minutes: string;
  onInteract: () => void;
  onChange: (minutes: string) => void;
};
/** One turn = one hour. Pointer capture keeps touch and mouse drags on the dial. */
export function TimeDial({ minutes, onInteract, onChange }: Props) {
  const colors = useTheme();
  const numeric = Number(minutes);
  const value =
    Number.isFinite(numeric) &&
    numeric >= TIME_DIAL_MIN &&
    numeric <= TIME_DIAL_MAX
      ? numeric
      : 60;
  const gesture = useRef<{
    pointer: number;
    lastAngle: number | null;
    rawMinutes: number;
    cx: number;
    cy: number;
  } | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const position = drag ?? value;
  const angle = position * 6;
  const ring = 2 * Math.PI * 97;
  const fraction = Math.min(1, position / 60);
  const end = (event: React.PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.pointer !== event.pointerId) return;
    gesture.current = null;
    setDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Zeitbudget durch Drehen einstellen"
      aria-valuemin={TIME_DIAL_MIN}
      aria-valuemax={TIME_DIAL_MAX}
      aria-valuenow={value}
      aria-valuetext={dialMinutesLabel(value)}
      data-testid="time-dial"
      style={{
        width: 214,
        height: 214,
        position: "relative",
        touchAction: "none",
        userSelect: "none",
        cursor: "grab",
        borderRadius: "50%",
        outlineOffset: 8,
        flexShrink: 0,
      }}
      onPointerDown={(event) => {
        if (
          !event.isPrimary ||
          (event.pointerType === "mouse" && event.button !== 0)
        )
          return;
        const bounds = event.currentTarget.getBoundingClientRect(),
          cx = bounds.left + bounds.width / 2,
          cy = bounds.top + bounds.height / 2;
        const radius = Math.hypot(event.clientX - cx, event.clientY - cy);
        if (radius > 135) return;
        // A drag may start on the label; it picks up once it reaches the ring.
        const start = dialAngle(event.clientX - cx, event.clientY - cy);
        const rawMinutes =
          start === null ? value : dialStartMinutes(value, start);
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = {
          pointer: event.pointerId,
          lastAngle: start,
          rawMinutes,
          cx,
          cy,
        };
        if (start === null) return;
        onInteract();
        setDrag(rawMinutes);
        onChange(String(snapDialMinutes(rawMinutes)));
      }}
      onPointerMove={(event) => {
        const current = gesture.current;
        if (!current || current.pointer !== event.pointerId) return;
        event.preventDefault();
        const next = dialAngle(
          event.clientX - current.cx,
          event.clientY - current.cy,
        );
        if (next === null) {
          current.lastAngle = null;
          return;
        }
        if (current.lastAngle === null) onInteract();
        current.rawMinutes = dialFollowMinutes(
          current.rawMinutes,
          current.lastAngle,
          next,
        );
        current.lastAngle = next;
        setDrag(current.rawMinutes);
        onChange(String(snapDialMinutes(current.rawMinutes)));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={() => {
        gesture.current = null;
        setDrag(null);
      }}
      onKeyDown={(event) => {
        const values: Record<string, number> = {
          ArrowUp: value + 1,
          ArrowRight: value + 1,
          ArrowDown: value - 1,
          ArrowLeft: value - 1,
          PageUp: value + 60,
          PageDown: value - 60,
          Home: TIME_DIAL_MIN,
          End: TIME_DIAL_MAX,
        };
        if (!(event.key in values)) return;
        event.preventDefault();
        onInteract();
        onChange(String(snapDialMinutes(values[event.key])));
      }}
    >
      <svg
        width="214"
        height="214"
        viewBox="0 0 214 214"
        aria-hidden="true"
        style={{
          overflow: "visible",
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
        }}
      >
        <circle
          cx="107"
          cy="107"
          r="97"
          fill="none"
          stroke={colors.buddy.inputBorderStrong}
          strokeWidth="19"
        />
        <circle
          cx="107"
          cy="107"
          r="97"
          fill="none"
          stroke={colors.ink('#1e563d')}
          strokeWidth="19"
          strokeLinecap="round"
          strokeDasharray={`${ring * fraction} ${ring}`}
          transform="rotate(-90 107 107)"
        />
        {Array.from({ length: 30 }, (_, i) => (
          <line
            key={i}
            x1="107"
            y1="26"
            x2="107"
            y2={i % 5 === 0 ? 34 : 31}
            stroke={colors.ink('#a4b5a0')}
            strokeWidth={i % 5 === 0 ? 2 : 1}
            transform={`rotate(${i * 12} 107 107)`}
          />
        ))}
        <g transform={`rotate(${angle} 107 107)`}>
          {dialTrail.map(({ x, y, color }, i) => (
            <circle key={i} cx={x} cy={y} r={9.5} fill={color} />
          ))}
        </g>
      </svg>
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 30,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 7,
          pointerEvents: "none",
          color: colors.ink('#1e2a1e'),
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <span
          style={{
            fontSize: value % 60 ? 19 : 32,
            lineHeight: 1.2,
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
          }}
        >
          {dialMinutesLabel(value)}
        </span>
        <span style={{ color: colors.ink('#596553'), fontSize: 11 }}>
          Drehen für eigene Zeit
        </span>
      </div>
    </div>
  );
}
