// 옷 틀이 만든 조각들을 화면에 그릴 수 있는 자료 하나로 묶는다.
/** 조각들을 하나로 합치고 법선과 뼈를 붙인다. */
export function pack(body, parts) {
  const total = parts.reduce((n, p) => n + p.pos.length / 3, 0),
    pos = new Float32Array(total * 3),
    nor = new Float32Array(total * 3),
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
      const top = (
          p.binds ? p.binds[i][0] : body.W.map((g, k) => [body.read(g, p.s[i], p.c[i]), body.boneIds[k]])
        )
          .sort((a, b) => b[0] - a[0])
          .slice(0, 3),
        t = top.reduce((a, [v]) => a + v, 0) || 1;
      for (let k = 0; k < 3; k++) bone[(o + i) * 4 + k] = top[k]?.[1] ?? 0;
      wgt[(o + i) * 3] = top[0][0] / t;
      wgt[(o + i) * 3 + 1] = (top[1]?.[0] ?? 0) / t;
      wgt[(o + i) * 3 + 2] = p.binds ? p.binds[i][1] : body.read(body.B, p.s[i], p.c[i]);
    }
    o += n;
  }
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3],
      ux = pos[b] - pos[a],
      uy = pos[b + 1] - pos[a + 1],
      uz = pos[b + 2] - pos[a + 2],
      vx = pos[c] - pos[a],
      vy = pos[c + 1] - pos[a + 1],
      vz = pos[c + 2] - pos[a + 2],
      x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    for (const q of [a, b, c]) {
      nor[q] += x;
      nor[q + 1] += y;
      nor[q + 2] += z;
    }
  }
  o = 0;
  for (const p of parts) {
    if (!p.open)
      for (let i = 0; i < p.rows; i++) {
        const a = (o + i * p.cols) * 3,
          b = a + (p.cols - 1) * 3;
        for (let k = 0; k < 3; k++) nor[a + k] = nor[b + k] = nor[a + k] + nor[b + k];
      }
    o += p.rows * p.cols;
  }
  for (let i = 0; i < nor.length; i += 3) {
    const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1;
    nor[i] /= l;
    nor[i + 1] /= l;
    nor[i + 2] /= l;
  }
  return { pos, nor, uv, edge, bone, wgt, tint, free, how, index: new Uint32Array(index) };
}
