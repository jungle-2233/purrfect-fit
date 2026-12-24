const CLIP_X = [16, 104];

/** 옷 봉에 걸려 카드 위쪽을 집고 있는 옷걸이. className으로 화면 폭에 따라 숨긴다. */
export function ClosetHanger({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 130 34"
      width={130}
      height={34}
      aria-hidden
      className={`pointer-events-none absolute -top-[25px] left-1/2 z-10 -translate-x-1/2 ${className}`}
    >
      <path
        d="M59.5 8.5 A5.8 5.8 0 1 1 67.6 12.6 Q65 13.8 65 16.5 V22"
        fill="none"
        stroke="#a3968a"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect x="8" y="19" width="114" height="4" rx="2" fill="#d9c2a5" />
      <rect x="8" y="19" width="114" height="1.4" rx="0.7" fill="#f1e4d3" />
      {CLIP_X.map((x) => (
        <g key={x}>
          <rect x={x + 0.6} y="18" width="10" height="15.4" rx="1.6" fill="#5c3d26" opacity="0.14" />
          <rect x={x} y="17" width="10" height="15.4" rx="1.6" fill="#f4eee7" stroke="#cfc0ae" strokeWidth="0.7" />
          <rect x={x + 2} y="23.4" width="6" height="1" rx="0.5" fill="#cfc0ae" />
        </g>
      ))}
    </svg>
  );
}
