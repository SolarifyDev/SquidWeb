import './projectAvatar.css';

/**
 * Unified, restrained monochrome Project Emblem (Octopus-inspired calm slate mark):
 * Avoids noisy rainbow letter avatars across multi-project dashboards while elevating
 * cleanly into Squid Ocean Blue on row hover.
 */
export function ProjectAvatar({ name: _name, size = 34 }: { name: string; size?: number }) {
  const iconSize = Math.round(size * 0.52);

  return (
    <span
      className="sq-projects-avatar"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 20 20"
        width={iconSize}
        height={iconSize}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.75" y="3.25" width="14.5" height="13.5" rx="3" />
        <path d="M2.75 7.25h14.5" />
        <circle cx="5.4" cy="5.25" r="0.6" fill="currentColor" stroke="none" />
        <circle cx="7.7" cy="5.25" r="0.6" fill="currentColor" stroke="none" />
        <path d="M6.25 11.25h4.25" />
        <path d="M6.25 13.75h7.5" />
      </svg>
    </span>
  );
}
