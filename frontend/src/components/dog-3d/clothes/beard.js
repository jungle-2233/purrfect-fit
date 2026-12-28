// 수염이 끝나는 높이. 턱뼈를 따라 움직이는 털의 끝에서 잰다.
const LOW = 0.25; // 낮은 쪽에서 이만큼 되는 털끝의 높이를 쓴다. 맨 아래 털은 목에 붙은 것이라 뺀다
const lines = new WeakMap(); // 몸마다 한 번만 잰다

/** @returns 높이(m) */
export function beardLine(body) {
  if (lines.has(body)) return lines.get(body);
  const { meta, reach, fur } = body.dog,
    { K, lo, size } = meta,
    jaw = meta.bones.findIndex(({ name }) => name === "jaw"),
    tips = [];
  for (let i = 0; i < Math.min(fur.root.length / 4, 40000); i++) {
    const o = i * 4;
    if (fur.bone[o] !== jaw || fur.wgt[o] < 128) continue;
    const at = [0, 1, 2].map((k) => (fur.root[o + k] / 65535) * size[k] + lo[k]),
      len = (fur.root[o + 3] / 65535) * reach * body.scale;
    tips.push(body.at(at)[1] + (((fur.pts[i * K + K - 1] >> 9) & 511) / 255 - 1) * len);
  }
  tips.sort((a, b) => a - b);
  const line = tips.length ? tips[(tips.length * LOW) | 0] : 0;
  lines.set(body, line);
  return line;
}
