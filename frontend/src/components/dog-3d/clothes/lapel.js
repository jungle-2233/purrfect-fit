// 카라: 목솔기에서 짧게 섰다가 바깥으로 접혀 어깨 위에 눕는 깃
import { clamp, COLS, mix, smooth } from "./grid.js";
import { emptyPart, rgb } from "./trims.js";

const TOP = COLS / 2; // 등 가운데 칸
const AROUND = 144; // 깃을 따라 나눈 칸 수
const UP = 4; // 서 있는 부분의 줄 수
const OUT = 14; // 누운 부분의 줄 수
const BOTH = 12; // 안쪽에도 겉감을 댔다는 표시(cloth-shader.js의 aEdge). 안감이면 목 뒤에서 깃 사이로 안감 색 띠가 보인다

/**
 * @param lapel { leafCm 누운 깃의 길이, pointCm 깃 끝이 뾰족하게 더 나온 길이(0이면 둥근 깃), open 갈라지는 자리("front" | "back"),
 *   standCm 서는 높이, fluffy 테두리 옷감(양털)으로 만든 도톰한 깃, color 몸판과 다른 색 }
 * @param on { surface, neck, ring, thick, fabric } 옷 겉면과 목솔기(tube-parts.js)
 */
export function makeLapel(body, lapel, { surface, neck, ring, thick, fabric }) {
  const { leafCm, pointCm = 0, standCm = 1.4, open = "front", fluffy = false, color, fur } = lapel,
    S = body.scale,
    room = Math.max(0.004, body.head + 0.004 * S - neck),
    stand = Math.min(standCm / 100, room),
    plump = fluffy ? 0.0045 : 0.0006 + thick * 0.3, // 깃의 두께
    gap = fluffy ? 0.05 : 0.035, // 갈라진 틈. 한 바퀴의 몇 배
    from = open === "front" ? 0 : TOP,
    girth = ring.reduce((sum, { r }) => sum + (r * 2 * Math.PI) / COLS, 0),
    part = emptyPart(AROUND + 1, UP + OUT + 2, [fluffy ? 1 : 0, 1], { open: true }),
    tint = color ? [...rgb(color), 0.5] : [0, 0, 0, 0],
    lines = [];
  for (let j = 0; j <= AROUND; j++) {
    const u = mix(gap / 2, 1 - gap / 2, j / AROUND),
      c = (from + u * COLS) % COLS,
      end = (Math.min(u, 1 - u) - gap / 2) * girth, // 갈라진 끝에서 잰 거리(m)
      base = ring[Math.round(c) % COLS],
      sharp =
        (pointCm / 100) * Math.exp(-(((end - 0.012) / 0.013) ** 2)) +
        (pointCm ? -0.35 * (leafCm / 100) * (1 - smooth(0, 0.012, end)) : 0),
      round = pointCm ? 1 : Math.sqrt(clamp(1 - (1 - clamp(end / (leafCm / 130), 0, 1)) ** 2, 0, 1)),
      long = (leafCm / 100) * mix(0.25, 1, round) + sharp,
      line = [];
    // 1. 목을 따라 선다
    for (let i = 0; i < UP; i++) {
      const f = i / (UP - 1);
      line.push({ p: stood(base, f * stand, thick * 0.6 + f * plump * 0.3), y: f * stand });
    }
    // 2. 접혀서 어깨 위로 눕는다. 접힌 자리부터 long만큼 옷 겉면을 따라간다
    for (let i = 0; i < OUT; i++) {
      const f = (i + 1) / OUT,
        d = f * (long + stand),
        lift =
          thick +
          plump * (1.1 + 0.9 * Math.sin(Math.PI * Math.min(1, f * 1.08))) +
          0.0025 * (1 - f) +
          (fluffy ? 0.002 : 0);
      line.push({
        p: d < stand ? stood(base, stand - d, lift + plump) : surface.down(c, d - stand, lift),
        y: stand + d,
      });
    }
    const tip = line.at(-1);
    line.push(
      { p: surface.down(c, long * 0.985, thick * 0.4), y: tip.y + 0.003 },
      { p: surface.down(c, long * 0.95, thick * 0.2), y: tip.y + 0.006 },
    );
    lines.push(line);
  }
  soften(lines);
  // 3. 줄마다 놓는다
  for (let i = 0; i < part.rows; i++)
    for (let j = 0; j <= AROUND; j++) {
      const { p, y } = lines[j][i],
        [s, c] = body.polar(...p),
        side = Math.min(j, AROUND - j),
        sewn = Math.min(side, part.rows - 3 - i); // 끝에서 두 칸 안쪽이 박음질이다
      part.pos.push(...p);
      // 사진에서 떼어 둔 카라가 있으면 그것을 실제 크기로 두른다. 갈라진 자리의 반대쪽이 사진 속 카라의 가운데다
      const [x, down] = [(j / AROUND - 0.5) * girth * 100, y * 100];
      part.uv.push(...(fabric.run("lapel", x, down) ?? fabric[fluffy ? "trim" : "piece"](x, down)));
      part.edge.push(!fluffy && sewn === 2 && i > UP ? 0.82 : 1, BOTH);
      part.tint.push(...tint);
      part.s.push(Math.min(s, body.total));
      part.c.push(c % COLS);
    }
  if (fur) part.fur = { mm: 6, ...fur };
  // 4. 깃의 가장자리를 따라 박는다
  if (!fluffy) {
    const [low, end, near] = [UP + 1, part.rows - 5, 2];
    part.sewn = [
      [
        ...Array.from({ length: end - low }, (_, k) => [low + k, near]),
        ...Array.from({ length: AROUND - near * 2 + 1 }, (_, k) => [end, near + k]),
        ...Array.from({ length: end - low }, (_, k) => [end - 1 - k, AROUND - near]),
      ],
    ];
  }
  return part;

  function stood({ s, c, r }, up, off) {
    const on = Math.min(s + up, body.total);
    return body.place(
      s + up,
      c,
      Math.max(body.read(body.R, on, c) + body.lay(on, c, 0.12), r * (1 - (0.06 * up) / 0.014)) + off,
    );
  }
}

/** 접힌 자리가 꺾여 보이지 않게 길이 방향으로 고른다. 양 끝 줄은 그대로 둔다 */
function soften(lines) {
  for (const line of lines)
    for (let n = 0; n < 2; n++) {
      const was = line.map(({ p }) => p);
      for (let i = UP + 1; i < line.length - 3; i++)
        line[i].p = was[i].map((v, k) => (was[i - 1][k] + v * 2 + was[i + 1][k]) / 4);
    }
}
