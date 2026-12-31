/** 화면의 그 칸이 맨 위에 오게 내린다. 없으면 false */
export function scrollToId(id: string): boolean {
  const target = document.getElementById(id);
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  return target !== null;
}
