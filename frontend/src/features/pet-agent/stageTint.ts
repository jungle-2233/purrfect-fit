/** 입은 옷 색을 옅게 섞은 배경색. 옷을 입지 않았으면 undefined라서 원래 배경색이 보인다. */
export const stageTint = (hex: string | null | undefined) =>
  hex ? `oklch(from color-mix(in srgb, ${hex} 22%, white) min(l, 0.96) c h)` : undefined;
