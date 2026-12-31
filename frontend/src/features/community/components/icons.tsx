const PATHS = {
  photo: "M7 4.5h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3ZM4 16.500l5-3.500 3.500 3 3-2.500 4.500 4M9 9.500h.01",
  ask: "M4 5h16v12h-8l-4.500 3.500V17H4V5ZM10 9.500a2 2 0 1 1 2.600 1.900c-.4.200-.6.500-.6 1M12 14.500h.01",
  book: "M12 6.500C10 5 7 4.500 4 4.500v13c3 0 6 .5 8 2 2-1.500 5-2 8-2v-13c-3 0-6 .5-8 2ZM12 6.500v13",
  care: "M7.500 4.500h9A2.500 2.500 0 0 1 19 7v11a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 18V7a2.500 2.500 0 0 1 2.500-2.500ZM9.500 3h5v3h-5V3ZM12 10v6M9 13h6",
  vet: "M6 4v5a4 4 0 0 0 8 0V4M10 13v2.500a4.500 4.500 0 0 0 9 0V13M19 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16.500 16.500 21 21",
  back: "m15 5-7 7 7 7",
  next: "m9 5 7 7-7 7",
  save: "M6.5 4h11v16L12 15.8 6.5 20V4Z",
  check: "m5 12.500 4.500 4.500L19 7.500",
};

export type IconName = keyof typeof PATHS;

/** 커뮤니티에서만 쓰는 선 아이콘. 뜻은 옆의 글자가 알려 준다. */
export function Icon({ name, className }: { name: IconName; className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
