// 옆모습 사진을 겉면에 감은 옷(tools/dog-clothes의 side_view.py). 무늬를 옷본이 아니라 겉면의 비율로 읽는다.
import { clamp, COLS, mix, smooth } from "./grid.js";

const TOP = COLS / 2; // 등 가운데 칸

/**
 * 옆모습 사진에서 앞다리 구멍이 있던 줄이 3D 옷의 구멍에 오도록 줄을 옮긴다. 등은 그대로 두고 구멍에 가까울수록 많이 옮긴다.
 * @param arm 사진 속 구멍의 [둘레 방향 자리, 줄]
 * @returns (줄 0~1, 둘레 방향 자리 0~1) => 사진에서 읽을 줄 0~1
 */
export function matchArm({ rows, hole, share }, arm) {
  if (!arm) return (part) => part;
  let [n, turn, row] = [0, 0, 0];
  hole.forEach((d, e) => {
    if (d > 0) return;
    n++;
    turn += share(e % COLS);
    row += ((e / COLS) | 0) / (rows - 1);
  });
  if (!n) return (part) => part;
  turn /= n;
  row /= n;
  return (part, at) => {
    const moved = part < row ? (part / row) * arm[1] : 1 - ((1 - part) / (1 - row)) * (1 - arm[1]);
    return mix(part, moved, smooth(turn - 0.42, turn - 0.08, at));
  };
}

/**
 * 배판은 가슴의 둥근 데를 넘어가느라 사진 속 배판보다 길게 놓일 때가 많다. 고르게 펴면 가슴의 라벨과 줄무늬가 길쭉해지므로,
 * 앞에서 보이는 가슴에서는 무늬의 크기를 지키고 모자라는 길이는 앞다리 사이부터 밑단까지에서 늘인다.
 * @param cloth { lens 칸마다 3D에 놓인 옷감의 길이, real 등 가운데 0 ~ 배 가운데 1인 자리에서 옷감의 원래 길이, share }
 * @returns (줄 0~1, 둘레 방향 자리 0~1) => 사진에서 읽을 줄 0~1
 */
export function keepScale({ lens, real, share }) {
  const LOOK = 0.5, // 가슴에서 앞다리 사이까지. 여기까지 크기를 지킨다
    LEAST = 0.25, // 그 아래의 무늬를 가장 많이 늘이는 정도
    stretch = Float32Array.from({ length: 65 }, (_, k) => {
      let c = TOP;
      while (c < COLS && share(c) < k / 64) c++;
      return clamp((lens[c % COLS] * real(0)) / (real(share(c)) * lens[TOP]), 1, 2.4);
    });
  return (part, at) => {
    const k = Math.min(63, at * 64) | 0,
      fast = mix(stretch[k], stretch[k + 1], at * 64 - k),
      turn = Math.min(LOOK, (1 - LEAST) / Math.max(1e-3, fast - LEAST)),
      slow = (1 - fast * turn) / (1 - turn),
      [a, b] = [fast * part, 1 - slow * (1 - part)],
      soft = Math.max(0.06 - Math.abs(a - b), 0); // 두 기울기가 만나는 자리를 둥글린다
    return Math.min(a, b) - (soft * soft) / 0.24;
  };
}

/** 사진에서 읽은 누빔의 볼록함. relief.map = 왼쪽 배 가운데 → 오른쪽 배 가운데, 목솔기 → 밑단의 높이(0~9)를 줄마다 이어 적은 글자. */
export function readRelief({ map, cols, highMm }) {
  const rows = map.length / cols,
    cell = (i, j) => Number(map[clamp(i, 0, rows - 1) * cols + clamp(j, 0, cols - 1)]) / 9;
  return (part, turn) => {
    const [y, x] = [part * (rows - 1), (turn * 0.5 + 0.5) * (cols - 1)],
      [i, j] = [Math.floor(y), Math.floor(x)];
    return (
      (highMm / 1000) *
      mix(mix(cell(i, j), cell(i, j + 1), x - j), mix(cell(i + 1, j), cell(i + 1, j + 1), x - j), y - i)
    );
  };
}

/** 사진에서 읽은, 옷감이 없는 자리(two_sides.py의 open_map). (줄 0~1, 둘레 방향 자리 -1~1) => 가장자리까지의 거리(가슴둘레의 비율). 음수면 트인 자리 */
export function readOpen({ map, cols, far }) {
  const rows = map.length / cols,
    cell = (i, j) => (parseInt(map[clamp(i, 0, rows - 1) * cols + ((j + cols) % cols)], 36) / 35) * 2 * far - far;
  return (part, turn) => {
    const [y, x] = [part * rows - 0.5, (turn * 0.5 + 0.5) * cols - 0.5],
      [i, j] = [Math.floor(y), Math.floor(x)];
    return mix(mix(cell(i, j), cell(i, j + 1), x - j), mix(cell(i + 1, j), cell(i + 1, j + 1), x - j), y - i);
  };
}

/**
 * 트인 자리(empty)와 앞다리 구멍(hole)을 합치고, 그 둘레에 실오라기처럼 남는 천을 없앤다. 숫자는 가장자리까지의 거리(m)이고 음수면 옷감이 없다.
 * 1. 가슴판 옆에서 트인 자리와 앞다리 구멍 사이에 짧게 남은 천은 앞다리를 가로지르므로 지운다.
 * 2. 두 자리가 거의 맞닿아 폭이 2 * least보다 가늘게 남은 천은 지운다.
 * 3. 다리를 건너뛰는 긴 칸은 구멍에 든 쪽을 그만큼 깊게 적어 다리를 가로질러 잘리지 않게 한다.
 */
export function openUp(hole, empty, rows, at, least) {
  const REACH = 5, // 둘레를 살필 칸 수
    both = hole.map((d, e) => Math.min(d, empty[e])),
    spots = Array.from({ length: hole.length }, (_, e) => at((e / COLS) | 0, e % COLS)),
    gap = (a, b) => Math.hypot(spots[a][0] - spots[b][0], spots[a][1] - spots[b][1], spots[a][2] - spots[b][2]),
    around = (e, reach, see) => {
      const [i, c] = [(e / COLS) | 0, e % COLS];
      for (let y = Math.max(0, i - reach); y <= Math.min(rows - 1, i + reach); y++)
        for (let x = c - reach; x <= c + reach; x++) see(y * COLS + ((x + COLS) % COLS));
    };
  for (let c = 0; c < COLS; c++) {
    let [from, far] = [-1, 0]; // 옷감이 없는 자리가 끝난 줄, 거기서부터 이어진 천의 길이
    for (let i = 1; i < rows; i++) {
      const e = i * COLS + c;
      far += gap(e, e - COLS);
      if (both[e] > 0) continue;
      if (from >= 0 && i - from > 1 && far < 8 * least) for (let k = from + 1; k < i; k++) both[k * COLS + c] = -least / 2;
      [from, far] = [i, 0];
    }
  }
  const thin = both.map((d, e) => {
      if (d <= 0 || d >= least) return d;
      let near = 1e9;
      around(e, REACH, (k) => both[k] >= least && (near = Math.min(near, gap(e, k))));
      return Math.min(d, Math.max(-least, 1.2 * least - near));
    }),
    out = thin.slice();
  thin.forEach((d, e) => d < 0 && around(e, 1, (k) => thin[k] > 0 && (out[e] = Math.min(out[e], thin[k] - gap(e, k)))));
  return out;
}

/** 점마다 옷감이 없는 자리까지의 거리(m). 음수면 옷감이 없다. openAt = readOpen의 결과, openRow = 옷 위의 자리를 사진의 줄로 바꾸는 함수 */
export const emptyFrom = (openAt, openRow, { rows, share, chestLen }) =>
  Float32Array.from({ length: rows * COLS }, (_, e) => {
    const c = e % COLS,
      a = share(c);
    return openAt(openRow(((e / COLS) | 0) / (rows - 1), a), (c < COLS / 2 ? -1 : 1) * a) * chestLen;
  });
