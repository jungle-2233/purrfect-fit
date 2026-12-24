// 내 옷장과 옷장 문이 함께 쓰는 연한 원목 색과 나뭇결.

// 나뭇결은 SVG 노이즈를 한 방향으로 길게 늘여 만든다. 색은 옅은 갈색이고 투명도로 진하기를 정한다.
function woodGrain(frequency: string, width: number, height: number, strength: number) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'><filter id='g' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='4' seed='7' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.53 0 0 0 0 0.38 0 0 0 0 0.25 ${strength} 0 0 0 ${-strength * 0.42}'/></filter><rect width='100%' height='100%' filter='url(#g)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export const WOOD_COLOR = "#e5d2bf";
export const WOOD_BACK_COLOR = "#efe0cd";
export const VERTICAL_GRAIN = woodGrain("0.07 0.003", 480, 640, 0.55);
export const HORIZONTAL_GRAIN = woodGrain("0.003 0.11", 640, 240, 0.6);
