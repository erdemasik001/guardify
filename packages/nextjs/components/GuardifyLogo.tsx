/** The shield on its dark tile, as in app/icon.svg. */
export const GuardifyLogo = ({ className = "size-8" }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <rect width="32" height="32" rx="9" className="fill-neutral" />
    <path d="M16 5.5c2.6 2.2 5.6 3.4 9 3.5v7c0 5.2-3.5 9-9 11-5.5-2-9-5.8-9-11V9c3.4-.1 6.4-1.3 9-3.5Z" fill="#fff" />
    <path
      d="m11.8 16.2 3 3 5.6-6"
      fill="none"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="stroke-neutral"
    />
  </svg>
);
