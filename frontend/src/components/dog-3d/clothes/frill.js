// 프릴: 어깨끈이나 목의 가장자리에 박은 짧은 주름 천. 밖으로 살짝 뻗고 끝으로 갈수록 물결친다.
import { clamp, COLS, mix, smooth } from "./grid.js";
import { emptyPart, move, rgb } from "./trims.js";

const TOP = COLS / 2; // 등 가운데 칸
const DOWN = 7; // 박은 줄에서 끝까지의 줄 수
const STEP = 0.0016; // 주름을 그릴 만큼 촘촘한 가로 간격(m)
const WAVE = 0.013; // 주름 하나의 폭(m)

/**
 * @param frill { lengthCm, edges 박는 자리들("strap" 어깨끈의 앞다리 쪽, "neck" 목둘레(세운 목이 있으면 그 위 끝), "hem" 밑단), full 천이 가장자리의 몇 배로 긴지, flare 밖으로 뻗치는 정도, color 몸판과 다른 색, lace 테두리 옷감(material.trim)의 결 }
 * @param cloth tube.js가 만든 겉면. neck = 세운 목의 겉면(없으면 null), hole = 점마다 트인 자리까지의 거리(음수면 트인 자리), down = 목솔기에서 잰 길이
 */
export function makeFrill(body, frill, { surface, neck, lens, rows, hole, down, thick, fabric }) {
  const { lengthCm = 1.8, edges = ["strap"], full = 1.8, flare = 0.9, color, lace = false } = frill,
    long = (lengthCm / 100) * Math.sqrt(body.scale),
    tint = color ? [...rgb(color), 0.5] : [0, 0, 0, 0],
    around = (far) => Array.from({ length: COLS + 1 }, (_, c) => [c, far(c % COLS)]),
    /** 박는 줄마다 [옷 겉면, 줄, 한 바퀴를 도는지, 천이 뻗는 쪽(밑단 쪽 1, 위쪽 -1)] */
    lines = edges.flatMap((edge) =>
      edge === "strap"
        ? straps(rows, hole, down).map((line) => [surface, line, false, 1])
        : [edge === "hem" ? [surface, around((c) => lens[c] - 0.004), true, 1] : [neck ?? surface, around(() => 0.002), true, neck ? -1 : 1]],
    );
  return lines.map(([surface, line, closed, side]) => {
    const path = even(line, (spot) => surface.down(...spot, thick * 0.6)),
      n = path.length,
      part = emptyPart(n, DOWN, [lace ? 1 : 0, 1], { open: true, free: [] });
    for (let i = 0; i < DOWN; i++)
      path.forEach(({ spot, far, whole }) => {
        const { p, tail, out } = surface.frame(spot, 0.006),
          t = i / (DOWN - 1),
          ends = closed ? 1 : smooth(0, long * 1.2, Math.min(far, whole - far)), // 양 끝은 좁아진다
          fold = Math.sin((far / (WAVE * Math.sqrt(body.scale))) * 2 * Math.PI + 0.8 * Math.sin(far * 160)),
          reach = long * mix(0.25, 1, ends) * t,
          rise = thick * 0.7 + 0.0012 + flare * reach * (1 - 0.35 * t) + fold * long * 0.16 * Math.sqrt(full - 1) * t * ends,
          at = move(p, [tail, side * (reach * 0.85 - 0.0015)], [out, rise]),
          [s, c] = body.polar(...p);
        part.pos.push(...at);
        part.uv.push(...(fabric.run("frill", far * 100 * full, t * lengthCm) ?? fabric.piece(far * 100 * full + 12, t * lengthCm + 3)));
        part.edge.push(mix(1, 0.7 + 0.32 * (fold * 0.5 + 0.5), t) * mix(0.72, 1, smooth(0, 0.3, t)), 9);
        part.tint.push(...tint);
        part.s.push(clamp(s, 0, body.total));
        part.c.push(c % COLS);
        part.free.push(0.25 * t);
      });
    return part;
  });
}

/** 어깨끈의 앞다리 쪽 가장자리. 칸마다 목에서 내려오다 처음으로 옷감이 끝나는 자리를 왼쪽과 오른쪽에서 하나씩 잇는다 */
function straps(rows, hole, down) {
  return [-1, 1].flatMap((side) => {
    const line = [];
    for (let k = 1; k < TOP; k++) {
      const c = TOP + side * k;
      for (let i = 1; i < rows; i++) {
        const [a, b] = [hole[(i - 1) * COLS + c], hole[i * COLS + c]];
        if (a > 0 && b <= 0) {
          const y = mix(down[(i - 1) * COLS + c], down[i * COLS + c], a / (a - b));
          // 끈이 끝나면 몸판의 가장자리로 뚝 떨어진다. 거기서 멈춘다
          if (!line.length || Math.abs(y - line.at(-1)[1]) < 0.012) line.push([c, y]);
          break;
        }
      }
    }
    // 몸판과 가슴판 쪽으로 내려간 곳은 뺀다
    const top = [...line].sort((a, b) => a[1] - b[1])[line.length >> 2]?.[1],
      strap = line.filter(([, y]) => y < top + 0.014);
    // 두 쪽 다 칸이 커지는 차례로 이어야 겉이 바깥을 본다
    return strap.length > 6 ? [side < 0 ? strap.reverse() : strap] : [];
  });
}

/** 꺾은선을 STEP 간격의 점으로 고르게 나눈다 */
function even(line, place) {
  const spots = line.map((spot) => place(spot)),
    far = [0];
  for (let k = 1; k < line.length; k++) far.push(far[k - 1] + Math.hypot(...spots[k].map((v, a) => v - spots[k - 1][a])));
  const whole = far.at(-1),
    n = Math.max(8, Math.round(whole / STEP));
  let k = 0;
  return Array.from({ length: n + 1 }, (_, j) => {
    const want = (whole * j) / n;
    while (k < line.length - 2 && far[k + 1] < want) k++;
    const t = clamp((want - far[k]) / (far[k + 1] - far[k] || 1), 0, 1);
    return { spot: [mix(line[k][0], line[k + 1][0], t), mix(line[k][1], line[k + 1][1], t)], far: want, whole };
  });
}
