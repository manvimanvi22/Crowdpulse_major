/** Ambient background: dark base, soft radial light and two thin luminous arcs. Purely decorative. */
export function LoginBackdrop() {
  return (
    <div className="cp-backdrop" aria-hidden>
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" className="cp-arcs">
        <defs>
          <linearGradient id="cp-arc-a" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#B88AFF" stopOpacity="0.95" />
            <stop offset="0.55" stopColor="#9B5CFF" stopOpacity="0.45" />
            <stop offset="1" stopColor="#9B5CFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="cp-arc-b" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#9B5CFF" stopOpacity="0" />
            <stop offset="0.5" stopColor="#B88AFF" stopOpacity="0.7" />
            <stop offset="1" stopColor="#9B5CFF" stopOpacity="0" />
          </linearGradient>
          <filter id="cp-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="14" />
          </filter>
        </defs>
        {/* large arc sweeping from the top towards the login card */}
        <path d="M 500 -60 C 880 90, 1080 420, 1130 960" stroke="url(#cp-arc-a)" strokeWidth="26" fill="none" filter="url(#cp-blur)" opacity="0.55" />
        <path d="M 500 -60 C 880 90, 1080 420, 1130 960" stroke="url(#cp-arc-a)" strokeWidth="2" fill="none" />
        {/* low arc under the feature row */}
        <path d="M -60 770 C 280 650, 720 640, 1120 980" stroke="url(#cp-arc-b)" strokeWidth="18" fill="none" filter="url(#cp-blur)" opacity="0.45" />
        <path d="M -60 770 C 280 650, 720 640, 1120 980" stroke="url(#cp-arc-b)" strokeWidth="1.6" fill="none" />
      </svg>
    </div>
  );
}
