import type { ReactNode } from 'react';

/** A four-point sparkle, as on a TV ident. */
export function Sparkle({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 0C12.9 7.6 16.4 11.1 24 12C16.4 12.9 12.9 16.4 12 24C11.1 16.4 7.6 12.9 0 12C7.6 11.1 11.1 7.6 12 0Z" />
    </svg>
  );
}

/** A number in Fraunces italic; when `on`, an orange ellipse grows behind it and a sparkle appears either side. */
export function Mark({ children, on = false, className = '' }: { children: ReactNode; on?: boolean; className?: string }) {
  return (
    <span className={`mark${on ? ' on' : ''} ${className}`}>
      <Sparkle className="mark-star" />
      <b>{children}</b>
      <Sparkle className="mark-star" />
    </span>
  );
}
