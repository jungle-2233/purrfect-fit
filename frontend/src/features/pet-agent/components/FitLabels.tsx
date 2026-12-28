import type { FitLines } from "@/components/dog-3d/AnimatedDogViewer";
import type { FitLabel } from "../fitMarks";

type Point = [number, number];
const RISE = 34; // 등 길이 선을 등에서 띄우는 거리(px)
// 라벨을 자리의 가운데, 왼쪽, 오른쪽에 붙인다. 화면 끝에서 잘리지 않게 라벨 너비(136px)만큼 안쪽에 둔다
const SIDES = {
  middle: { shift: "-50%", left: (x: number) => `clamp(68px, ${x}px, calc(100% - 68px))` },
  before: { shift: "-100%", left: (x: number) => `max(136px, ${x}px)` },
  after: { shift: "0", left: (x: number) => `min(${x}px, calc(100% - 136px))` },
};
const path = (points: Point[]) => `M${points.map((point) => point.map(Math.round).join(",")).join("L")}`;

/** 등은 몸 위로 띄운 자, 목과 가슴은 몸을 두른 줄자로 그린다. spot = 라벨을 붙일 자리 */
function shapeOf(part: FitLabel["part"], lines: FitLines) {
  const line = lines[part];
  const [from, to] = [line[0], line[line.length - 1]];
  if (part === "back") {
    const y = Math.min(from[1], to[1]) - RISE;
    const [a, b]: Point[] = [[from[0], y], [to[0], y]];
    return { ends: [from, to], solid: path([a, b]), dashed: path([from, a]) + path([b, to]), spot: [(a[0] + b[0]) / 2, y - 4], side: SIDES.middle, isAbove: true };
  }
  if (part === "chest") return { ends: [from, to], band: path(line), spot: [to[0], to[1] + 14], side: SIDES.middle };
  return { ends: [from, to], band: path(line), spot: [to[0], to[1] + 4], side: to[0] < lines.chest[0][0] ? SIDES.before : SIDES.after };
}

/** 3D 강아지 위에 부위마다 재는 선과 라벨을 얹는다. */
export function FitLabels({ labels, lines }: { labels: FitLabel[]; lines: FitLines }) {
  const drawn = labels.map((label) => ({ ...label, ...shapeOf(label.part, lines) }));
  return (
    <div className="pointer-events-none absolute inset-0">
      <svg aria-hidden className="absolute inset-0 size-full overflow-visible" fill="none" strokeLinecap="round">
        {drawn.map(({ part, color, ends, band, solid, dashed }) => (
          <g key={part} stroke={color}>
            {band && <path d={band} stroke="#fff" strokeWidth="4.5" />}
            {band && <path d={band} strokeWidth="2" strokeDasharray="4 4" />}
            {dashed && <path d={dashed} strokeWidth="1.5" strokeDasharray="3 4" />}
            {solid && <path d={solid} strokeWidth="2.5" />}
            {ends.map(([x, y]) => <circle key={`${x}/${y}`} cx={x} cy={y} r="4" fill="#fff" strokeWidth="2" />)}
          </g>
        ))}
      </svg>
      {drawn.map(({ part, color, title, sub, spot: [x, y], side, isAbove }) => (
        <p key={part} className="absolute rounded-[9px] px-2 py-1 text-center text-[12px] leading-[1.35] font-bold whitespace-nowrap text-white"
          style={{ left: side.left(x), top: isAbove ? `max(44px, ${y}px)` : y, transform: `translate(${side.shift}, ${isAbove ? "-100%" : "0"})`, background: color }}>
          {title}
          {sub && <span className="block text-[11px] font-medium">{sub}</span>}
        </p>
      ))}
    </div>
  );
}
