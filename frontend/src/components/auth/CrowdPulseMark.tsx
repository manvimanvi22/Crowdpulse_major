import { useId } from "react";

/** Waveform logo mark: a single pulse line with a violet gradient stroke. */
export function CrowdPulseMark({ size = 36 }: { size?: number }) {
  const id = useId();
  return (
    <svg
      width={size}
      height={size * 0.72}
      viewBox="0 0 48 34"
      fill="none"
      aria-hidden
      className="shrink-0"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="48" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#B88AFF" />
          <stop offset="1" stopColor="#9B5CFF" />
        </linearGradient>
      </defs>
      <path
        d="M2 19 H9 L13 8 L19 30 L25 3 L31 31 L36 12 L39 19 H46"
        stroke={`url(#${id})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
