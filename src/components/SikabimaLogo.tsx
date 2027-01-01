import { useId } from 'react';

interface SikabimaLogoProps {
  className?: string;
  size?: number;
}

export function SikabimaLogo({ className = '', size = 84 }: SikabimaLogoProps) {
  return (
    <img
      src="/sikabima-logo.png"
      alt="Logo SIKABIMA"
      width={size}
      height={Math.round(size * (512 / 488))}
      className={`shrink-0 object-contain select-none ${className}`}
      draggable={false}
    />
  );
}

/** Subtle geometric dark-gold lattice pattern used strictly in the hero surface */
export function HeroGeometricPattern() {
  const uid = useId().replace(/:/g, '');
  const patId = `sk-geo-${uid}`;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.16]"
      aria-hidden="true"
    >
      <defs>
        <pattern id={patId} width="64" height="64" patternUnits="userSpaceOnUse">
          <path
            d="M32 0L64 32L32 64L0 32Z"
            fill="none"
            stroke="#f0b418"
            strokeWidth="0.65"
          />
          <circle cx="32" cy="32" r="2.2" fill="#f0b418" fillOpacity="0.5" />
          <path
            d="M16 16L48 16L48 48L16 48Z"
            fill="none"
            stroke="#f0b418"
            strokeWidth="0.35"
            strokeOpacity="0.6"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patId})`} />
    </svg>
  );
}
