// 옷 틀이 만든 조각들을 화면에 그릴 수 있는 자료 하나로 묶는다.
import { length3 } from "./grid.js";

/** 조각들을 하나로 합치고 법선과 뼈를 붙인다. */
export function pack(body, parts) {
  const total = parts.reduce((n, p) => n + p.pos.length / 3, 0),
    pos = new Float32Array(total * 3),
    uv = new Float32Array(total * 2),
    edge = new Float32Array(total * 2),
    bone = new Uint8Array(total * 4),
    wgt = new Float32Array(total * 3),
    tint = new Float32Array(total * 4),
    free = new Float32Array(total),
    how = new Float32Array(total * 2),
    index = [];
  let o = 0;
  for (const p of parts) {
    const n = p.pos.length / 3;
    pos.set(p.pos, o * 3);
    uv.set(p.uv, o * 2);
    edge.set(p.edge, o * 2);
    if (p.tint) tint.set(p.tint, o * 4);
    if (p.free) free.set(p.free, o);
    if (p.how) for (let i = 0; i < n; i++) how.set(p.how, (o + i) * 2);
    for (let i = 0; i < p.rows - 1; i++)
      if (!p.strips || (i + 1) % p.strips)
        for (let j = 0; j < p.cols - 1; j++) {
          const a = o + i * p.cols + j,
            b = a + 1,
            c = a + p.cols,
            d = c + 1;
          if (Math.max(edge[a * 2 + 1], edge[b * 2 + 1], edge[c * 2 + 1], edge[d * 2 + 1]) < -0.004) continue;
          if (p.flip) index.push(a, b, c, b, d, c);
          else index.push(a, c, b, b, c, d);
        }
    for (let i = 0; i < n; i++) {
      // 뼈는 셋까지만 쓴다. 네 번째 뼈의 무게를 모두에서 빼면, 이웃한 점에서 셋이 바뀌어도 옷감이 튀지 않는다
      const own =
          p.binds?.[i][0] ??
          body.follow(p.s[i], p.c[i], p.pos.slice(i * 3, i * 3 + 3)).map((w, k) => [w, body.boneIds[k]]),
        all = own.sort((a, b) => b[0] - a[0]),
        fourth = all[3]?.[0] ?? 0,
        top = all.slice(0, 3).map(([w, id]) => [w - fourth, id]),
        t = top.reduce((a, [v]) => a + v, 0) || 1;
      for (let k = 0; k < 3; k++) bone[(o + i) * 4 + k] = top[k]?.[1] ?? 0;
      wgt[(o + i) * 3] = top[0][0] / t;
      wgt[(o + i) * 3 + 1] = (top[1]?.[0] ?? 0) / t;
      wgt[(o + i) * 3 + 2] = p.binds ? p.binds[i][1] : body.read(body.B, p.s[i], p.c[i]);
    }
    o += n;
  }
  return {
    pos,
    nor: facing(pos, index, parts),
    uv,
    edge,
    bone,
    wgt,
    tint,
    free,
    how,
    index: new Uint32Array(index),
  };
}

/** 점마다 겉을 보는 방향. 둘레의 삼각형을 넓이만큼 평균한다. parts = pack에 넣은 조각들 */
export function facing(pos, index, parts) {
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3,
      ux = pos[b] - pos[a],
      uy = pos[b + 1] - pos[a + 1],
      uz = pos[b + 2] - pos[a + 2],
      vx = pos[c] - pos[a],
      vy = pos[c + 1] - pos[a + 1],
      vz = pos[c + 2] - pos[a + 2],
      x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) {
      const q = k === 0 ? a : k === 1 ? b : c;
      nor[q] += x;
      nor[q + 1] += y;
      nor[q + 2] += z;
    }
  }
  let o = 0;
  for (const p of parts) {
    // 같은 자리에 둘씩 있는 칸은 겉을 보는 방향도 같다
    for (const [j, j1] of [...(p.open ? [] : [[0, p.cols - 1]]), ...(p.twins ?? [])])
      for (let i = 0; i < p.rows; i++) {
        const [a, b] = [(o + i * p.cols + j) * 3, (o + i * p.cols + j1) * 3];
        for (let k = 0; k < 3; k++) nor[a + k] = nor[b + k] = nor[a + k] + nor[b + k];
      }
    o += p.rows * p.cols;
  }
  for (let i = 0; i < nor.length; i += 3) {
    const l = length3(nor[i], nor[i + 1], nor[i + 2]) || 1;
    nor[i] /= l;
    nor[i + 1] /= l;
    nor[i + 2] /= l;
  }
  return nor;
}
