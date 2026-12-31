// 여러 마리를 한 화면에 그릴 때 그래픽 카드가 할 셈을 줄인다. 보이는 모습은 그대로다.

const FLOCK = 1024; // 털을 이만큼씩 묶어 차례를 바꾼다. 털은 앞에서부터 잘라 그리므로, 멀리 옮기면 한쪽만 성겨진다
const BANDS = [-0.6, -0.2, 0.2, 0.6]; // 살이 위아래로 보는 정도(-1~1)를 나누는 자리
const SIDES = 32; // 둘레를 이만큼으로 나눈다

/**
 * 같은 쪽을 보는 털끼리 이웃하게 차례를 바꾼다. 그래픽 카드는 이웃한 털 몇 올을 한꺼번에 셈해서,
 * 몸 반대쪽 털을 건너뛰어도(dog.js의 skipBack) 이웃까지 다 반대쪽이어야 셈이 준다.
 * @param a 털 { root, col, bone, wgt, nor, pts }. 새 배열로 갈아 끼운다
 */
export function lineUp(a) {
  const n = a.root.length / 4, { nor } = a;
  const slot = new Uint16Array(n); // 털마다 살이 보는 쪽의 번호
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const band = BANDS.findIndex((edge) => nor[p + 1] < edge * 127), around = Math.floor((Math.atan2(nor[p + 2], nor[p]) / Math.PI + 1) * 0.4999 * SIDES);
    slot[i] = (band < 0 ? BANDS.length : band) * SIDES + around;
  }
  const from = new Uint32Array(n); // 새 자리마다 옮겨 올 털의 번호
  const next = new Uint32Array((BANDS.length + 1) * SIDES + 1);
  for (let start = 0; start < n; start += FLOCK) {
    const end = Math.min(n, start + FLOCK);
    next.fill(0);
    for (let i = start; i < end; i++) next[slot[i] + 1]++;
    for (let k = 1; k < next.length; k++) next[k] += next[k - 1];
    for (let i = start; i < end; i++) from[start + next[slot[i]]++] = i;
  }
  for (const name of ["root", "col", "bone", "wgt", "nor", "pts"]) {
    const old = new Uint32Array(a[name].slice().buffer), each = old.length / n, sorted = new Uint32Array(old.length); // 네 바이트씩 옮긴다
    for (let i = 0, to = 0; i < n; i++) for (let k = 0, at = from[i] * each; k < each; k++) sorted[to++] = old[at++];
    a[name] = new a[name].constructor(sorted.buffer);
  }
}

/**
 * 살을 성기게 만든다. 점은 그대로 두고, 가까운 점들을 하나로 합쳐 세모의 수만 줄인다.
 * @param skin 살 { pos, nor, idx }. dog.bin의 sPos, sNor, sIdx
 * @param cell 이 거리(m) 안의 점들을 하나로 합친다
 * @returns 합친 점으로 이은 세모들의 점 번호
 */
export function coarsen({ pos, nor, idx }, cell) {
  const n = pos.length / 3;
  const kept = new Map(); // 칸마다 남긴 점
  const to = new Uint32Array(n);
  const at = (v) => Math.floor(v / cell) + 512;
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    // 얇은 귀의 앞뒤가 하나로 합쳐지지 않게, 살이 보는 쪽도 함께 본다
    const x = nor[i * 4], y = nor[i * 4 + 1], z = nor[i * 4 + 2], ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    const side = ax > ay && ax > az ? (x > 0 ? 0 : 1) : ay > az ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5;
    const key = ((at(pos[p]) * 1024 + at(pos[p + 1])) * 1024 + at(pos[p + 2])) * 6 + side;
    if (!kept.has(key)) kept.set(key, i);
    to[i] = kept.get(key);
  }
  const out = [];
  for (let f = 0; f < idx.length; f += 3) {
    const a = to[idx[f]], b = to[idx[f + 1]], c = to[idx[f + 2]];
    if (a !== b && b !== c && c !== a) out.push(a, b, c);
  }
  return new Uint32Array(out);
}
