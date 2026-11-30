import React from 'react';

// Original artwork: three team "rooms" around a shared core, each holding its own projects.
export function SpacesIllustration() {
  return (
    <svg width="188" height="134" viewBox="0 0 188 134" fill="none" aria-hidden>
      <defs>
        <linearGradient id="sq-space-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5aa9ee" /><stop offset="1" stopColor="#0d80d8" /></linearGradient>
        <linearGradient id="sq-space-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#b69af2" /><stop offset="1" stopColor="#7c5ce0" /></linearGradient>
        <linearGradient id="sq-space-c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3fc58a" /><stop offset="1" stopColor="#00874d" /></linearGradient>
      </defs>

      <ellipse cx="94" cy="124" rx="62" ry="6" fill="#0f172a" opacity="0.06" />

      <Room x={14} y={50} fill="url(#sq-space-a)" rotate={-8} />
      <Room x={100} y={46} fill="url(#sq-space-c)" rotate={7} />
      <Room x={57} y={8} fill="url(#sq-space-b)" rotate={0} />

      <circle cx="94" cy="88" r="17" fill="#fff" stroke="#e2e8f0" strokeWidth="2" />
      <path d="M86 92c0-5 3.6-9 8-9s8 4 8 9" stroke="#0d80d8" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M88 92v4M92 92v5M96 92v5M100 92v4" stroke="#0d80d8" strokeWidth="2" strokeLinecap="round" />
      <circle cx="91" cy="88" r="1.2" fill="#0d80d8" /><circle cx="97" cy="88" r="1.2" fill="#0d80d8" />
    </svg>
  );
}

function Room({ x, y, fill, rotate }: { x: number; y: number; fill: string; rotate: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate} 37 30)`}>
      <rect width="74" height="60" rx="14" fill={fill} />
      <rect x="10" y="12" width="24" height="16" rx="4" fill="#fff" opacity="0.92" />
      <rect x="40" y="12" width="24" height="16" rx="4" fill="#fff" opacity="0.7" />
      <rect x="10" y="34" width="24" height="14" rx="4" fill="#fff" opacity="0.7" />
      <rect x="14" y="17" width="10" height="2.4" rx="1.2" fill="#0f172a" opacity="0.35" />
      <rect x="14" y="21.5" width="15" height="2.4" rx="1.2" fill="#0f172a" opacity="0.2" />
    </g>
  );
}
