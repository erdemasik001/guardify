/** Blurred colour wash behind the headline. Decorative. */
export const HeroGlow = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 1000 640" className={className} aria-hidden="true">
    <defs>
      <filter id="hero-glow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="40" />
      </filter>
    </defs>
    <g filter="url(#hero-glow)">
      <ellipse cx="720" cy="70" rx="170" ry="62" transform="rotate(-24 720 70)" fill="#ff9d70" />
      <ellipse cx="560" cy="130" rx="150" ry="62" transform="rotate(-14 560 130)" fill="#f77fa6" />
      <ellipse cx="440" cy="205" rx="180" ry="72" transform="rotate(16 440 205)" fill="#e85bcb" />
      <ellipse cx="640" cy="345" rx="190" ry="58" transform="rotate(20 640 345)" fill="#7a4bff" />
      <ellipse cx="440" cy="400" rx="240" ry="54" transform="rotate(-20 440 400)" fill="#5b6bff" />
      <ellipse cx="250" cy="480" rx="140" ry="44" transform="rotate(-20 250 480)" fill="#93c4ff" />
    </g>
  </svg>
);
