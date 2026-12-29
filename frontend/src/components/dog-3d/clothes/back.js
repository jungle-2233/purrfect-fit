// 꼬리털이 기대는 등. 꼬리는 옷과 따로 흔들려서 옷 모양에 미리 맞춰 둘 수 없으므로,
// 옷을 입은 등을 둥근 통으로 어림해 두고 화면에 그릴 때 그 안으로 들어간 꼬리털을 밖으로 밀어낸다(dog.js의 rested).
import * as THREE from "three";

export const RINGS = 5; // 통의 마디 수. dog.js의 uBack과 같다
const LONG = 0.16; // 밑단에서 앞으로 통을 만드는 길이(m)
const SLAB = 0.009; // 마디 하나를 어림할 때 보는 폭의 반(m)
const LIFT = 0.001; // 옷감 위로 띄우는 높이(m)
const STOP = 0.004; // 등 가운데의 옷은 꼬리가 시작되는 자리에서 이만큼(m) 앞에 멈춘다. settle.js의 keepOut과 같다
const JUT = 0.006; // 이보다 많이 튀어나온 부품은 따라가지 않는다(m)

export const backUniform = () => ({
  value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, 0, 0)),
});

/**
 * @param cloth 한데 묶은 옷(pack.js)
 * @returns 마디마다 { at: 가운데, far: 반지름, bone, wgt }. 뒤에서 앞으로. 등을 덮지 않는 옷이면 null
 */
export function makeBack(body, cloth) {
  const S = body.scale,
    { pos, nor } = cloth,
    tail = body.at(body.dog.meta.bones.find((b) => b.name === "tail0").at)[2],
    tops = [];
  for (let v = 0; v < pos.length / 3; v++)
    if (nor[v * 3 + 1] > 0.2 && pos[v * 3 + 2] < tail + (LONG + 0.05) * S) tops.push(v);
  // 올인원의 바지는 꼬리 양옆을 지나 뒤로 더 이어진다. 거기까지 등으로 보면 꼬리 밑동의 털이 통에 밀려 살에서 떨어지고 맨살이 드러난다
  const hem = tops.reduce(
    (z, v) => (Math.abs(pos[v * 3]) < 0.012 * S ? Math.min(z, pos[v * 3 + 2]) : z),
    Infinity,
  );
  if (!Number.isFinite(hem)) return null;
  const from = Math.max(hem, tail + STOP * S);
  const rings = Array.from({ length: RINGS }, (_, k) => {
    const z = from + (SLAB / 2 + (LONG * k) / (RINGS - 1)) * S;
    return ringAt(
      cloth,
      tops.filter((v) => Math.abs(pos[v * 3 + 2] - z) < SLAB * S),
      z,
      S,
    );
  });
  return rings.every(Boolean) ? rings : null;
}

/** 점들을 지나는 원. 가운데는 좌우 대칭인 자리에 있다: x² + y² = 2·cy·y + q */
function ringAt({ pos, bone, wgt }, points, z, S) {
  if (points.length < 12) return null;
  let [n, y1, y2, r1, ry] = [0, 0, 0, 0, 0];
  for (const v of points) {
    const [x, y] = [pos[v * 3], pos[v * 3 + 1]],
      r = x * x + y * y;
    n++;
    y1 += y;
    y2 += y * y;
    r1 += r;
    ry += r * y;
  }
  const down = n * y2 - y1 * y1;
  if (down < 1e-12) return null;
  const cy = (n * ry - y1 * r1) / down / 2,
    far = Math.sqrt(Math.max(1e-6, (r1 - 2 * cy * y1) / n + cy * cy));
  let out = 0;
  const total = new Map();
  for (const v of points) {
    const over = Math.hypot(pos[v * 3], pos[v * 3 + 1] - cy) - far;
    if (over < JUT * S) out = Math.max(out, over);
    const w = [wgt[v * 3], wgt[v * 3 + 1]];
    [w[0], w[1], 1 - w[0] - w[1]].forEach((part, k) => {
      const id = bone[v * 4 + k];
      total.set(id, (total.get(id) ?? 0) + part / points.length);
    });
  }
  return { at: [0, cy, z], far: far + out + LIFT * S, weights: [...total] };
}

/** 지금 자세의 통을 셰이더에 넘긴다. now = 뼈마다의 행렬(motion.js) */
export function poseBack(rings, now, uniform) {
  rings.forEach(({ at: [x, y, z], far, weights }, k) => {
    const p = [0, 0, 0];
    for (const [id, w] of weights)
      for (let a = 0; a < 3; a++) {
        const o = id * 12 + a * 4;
        p[a] += w * (now[o] * x + now[o + 1] * y + now[o + 2] * z + now[o + 3]);
      }
    uniform.value[k].set(...p, far);
  });
}
