type Props = { className?: string };

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

export function PawIcon({ className }: Props) {
  return (
    <svg viewBox="4.4 6 22 19" className={className} fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
      <path d="M15.4 15.657c-3.337 0-6.16 2.952-6.16 5.647 0 1.925 1.54 2.823 3.208 2.823 1.284 0 1.925-.513 2.952-.513s1.668.513 2.952.513c1.668 0 3.208-.898 3.208-2.823 0-2.695-2.823-5.647-6.16-5.647Z" />
      <circle cx="7.187" cy="14.116" r="1.925" />
      <circle cx="12.063" cy="8.984" r="2.053" />
      <circle cx="18.737" cy="8.984" r="2.053" />
      <circle cx="23.614" cy="14.116" r="1.925" />
    </svg>
  );
}

export function BagIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 22 22" className={className} strokeWidth="1.7" {...line}>
      <path d="M4.583 7.333h12.834l.916 11H3.667l.916-11ZM8.25 8.25V5.5a2.75 2.75 0 0 1 5.5 0v2.75" />
    </svg>
  );
}

export function BellIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} strokeWidth="2" {...line}>
      <path d="M18 8.5a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5ZM13.7 20a2 2 0 0 1-3.4 0" />
    </svg>
  );
}

export function MailIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} strokeWidth="2" {...line}>
      <path d="M5 5.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM3.5 7l8.5 6.5L20.5 7" />
    </svg>
  );
}

export function PawChatIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} strokeWidth="2" {...line}>
      <path d="M6.5 3.5h11A3.5 3.5 0 0 1 21 7v8.5a3.5 3.5 0 0 1-3.5 3.5H12l-4.5 3v-3h-1A3.5 3.5 0 0 1 3 15.5V7a3.5 3.5 0 0 1 3.5-3.5z" />
      <g transform="translate(0 -1.3)" fill="currentColor" stroke="none">
        <path d="M12 12.2c-1.9 0-3.3 1.5-3.3 2.9 0 1 .8 1.5 1.7 1.5.6 0 1-.2 1.6-.2s1 .2 1.6.2c.9 0 1.7-.5 1.7-1.5 0-1.4-1.4-2.9-3.3-2.9z" />
        <circle cx="8" cy="11.3" r="1.15" />
        <circle cx="10.5" cy="8.9" r="1.2" />
        <circle cx="13.5" cy="8.9" r="1.2" />
        <circle cx="16" cy="11.3" r="1.15" />
      </g>
    </svg>
  );
}

export function BoxIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} strokeWidth="2" {...line}>
      <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7ZM4 8.5l8 4.5 8-4.5M12 13v7" />
    </svg>
  );
}

export function TrashIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} strokeWidth="2" {...line}>
      <path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" />
    </svg>
  );
}

export function StoreIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} strokeWidth="2" {...line}>
      <path d="M5 4h14l2 4.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0L5 4ZM4.5 12v8h15v-8M9.5 20v-4.5h5V20" />
    </svg>
  );
}

export function UserIcon({ className }: Props) {
  return (
    <svg viewBox="0 0 20 20" className={className} strokeWidth="2" {...line}>
      <path d="M15.833 17.5v-1.667A3.333 3.333 0 0 0 12.5 12.5h-5a3.333 3.333 0 0 0-3.333 3.333V17.5" />
      <circle cx="10" cy="5.833" r="3.333" />
    </svg>
  );
}
