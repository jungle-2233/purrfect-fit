"""블렌더 강아지(GLB) + 털 → 웹용 한 파일(dog.bin). python src/build.py 털빽빽함 출력폴더 먼저받을수 전체수"""
import os, sys, json, struct, gzip, time, numpy as np
from scipy.ndimage import gaussian_filter
import fur, rig; from shape import *
t0 = time.time(); scale, out = float(sys.argv[1]), sys.argv[2]; FIRST = int(sys.argv[3]) if len(sys.argv) > 3 else 10 ** 9
b = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'white-curly-dog.body.glb'), 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; g = json.loads(b[20:20 + n]); base = 28 + n
def acc(i):
    a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; ty = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]; c = {'SCALAR': 1, 'VEC3': 3}[a['type']]
    x = np.frombuffer(b, ty, a['count'] * c, base + v.get('byteOffset', 0) + a.get('byteOffset', 0)); return x.reshape(-1, c) if c > 1 else x
M = {}
for p in g['meshes'][0]['primitives']:
    f = lambda q: np.stack([q[:, 0], -q[:, 2], q[:, 1]], 1)                       # GLB(위=Y) → 블렌더(위=Z)
    M[g['materials'][p['material']]['name']] = dict(p=f(acc(p['attributes']['POSITION'])), n=f(acc(p['attributes']['NORMAL'])), c=acc(p['attributes']['COLOR_0']).copy(), i=acc(p['indices']).astype(np.uint32).reshape(-1, 3))
for X in M.values():
    q = X['p'][X['i']]; fl = (np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]) * X['n'][X['i']].mean(1)).sum(1) < 0
    if fl.mean() > .5: X['i'] = X['i'][:, ::-1]
e = M['Eye']; e['n'] = e['p'] - EYE * np.where(e['p'][:, :1] < 0, V(-1, 1, 1), V(1, 1, 1)); e['n'] /= np.linalg.norm(e['n'], axis=1, keepdims=True)      # 눈알 법선이 안쪽을 보고 있어 바로잡음
for X in (e,):
    q = X['p'][X['i']]; fl = (np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]) * X['n'][X['i']].mean(1)).sum(1) < 0; X['i'] = np.where(fl[:, None], X['i'][:, ::-1], X['i'])
S = M['Skin']; F = len(S['i'])
fur.TAB[:, 2] *= .78                                                               # 웹은 한 올의 점이 적어 감긴 수를 줄임
K = 9; H = fur.grow(dict(p=S['p'], n=S['n'], tri=S['i'], tuv=np.zeros((F, 3, 2), np.float32), skin=np.ones(F, bool)), scale=scale, K=K, seed=5, mult=[.9, 1, 1, 1.1, 2.3, 2.2, 1.35, .85])
m = len(H['pos']); r = np.random.default_rng(2); o = r.permutation(m); m = min(m, int(sys.argv[4])) if len(sys.argv) > 4 else m; H = {k: v[o][:m] for k, v in H.items()}; pos = H['pos']; print('strands', m, round(time.time() - t0, 1))

# 털이 얼마나 빽빽한지 담은 격자 → 곱슬 사이 그늘
h = .0016; lo = np.array([-.135, -.345, -.004]); dim = np.array([170, 420, 290]); vol = np.zeros(dim, np.float32)
wid = (H['w'] @ np.array([.44, .44, .42, .36, .27, .27, .34, .46], np.float32)) * 1e-3 * r.normal(1, .15, m).clip(.6, 1.4)
a, c = pos[:, :-1], pos[:, 1:]; seg = np.linalg.norm(c - a, axis=2)
for u in (.17, .5, .83):
    q = ((a + (c - a) * u - lo) / h).astype(np.int32).reshape(-1, 3); ok = ((q >= 0) & (q < dim)).all(1)
    np.add.at(vol, tuple(q[ok].T), (seg * wid[:, None] / 3).reshape(-1)[ok])
vol /= h ** 3                                                                      # 1/m: 지나가며 가려지는 정도
ax = [lo[i] + h * (np.arange(dim[i]) + .5) for i in range(3)]; solid = np.zeros(dim, np.float32)
for i, x in enumerate(ax[0]):
    if x > 0: Y, Z = np.meshgrid(ax[1], ax[2], indexing='ij'); d = sdf(np.stack([np.full_like(Y, x), Y, Z], -1).astype(np.float32)); solid[i] = step(.0008, -.0012, d); solid[int(round((-x - lo[0]) / h - .5))] = solid[i]
fine = gaussian_filter(vol, .8); curl = gaussian_filter(vol, 1.5); dens = fine + solid * 900
def at(V_, p): q = ((p - lo) / h).astype(np.int32); q = np.clip(q, 0, dim - 1); return V_[q[..., 0], q[..., 1], q[..., 2]]
def march(p, d, steps, k):
    s = np.zeros(p.shape[:-1], np.float32); prev = steps[0] * .5
    for i, x in enumerate(steps): nx = (x + steps[i + 1]) / 2 if i + 1 < len(steps) else x * 1.15; s += at(dens, p + d * x) * (nx - prev); prev = nx
    return np.exp(-s * k * 222e3 / m)
gold = (1 + 5 ** .5) / 2; ND = 16; dirs = np.array([[np.cos(2 * np.pi * i / gold) * np.sqrt(1 - z * z), np.sin(2 * np.pi * i / gold) * np.sqrt(1 - z * z), z] for i, z in enumerate(np.linspace(.96, -.70, ND))], np.float32)
half = pos[:, ::2]; ao = np.zeros(half.shape[:2], np.float32); tw = 0
for d in dirs: w = .55 + .45 * d[2]; ao += w * march(half, d, [.002, .0045, .008, .014, .024, .040, .064], .15); tw += w
ao /= tw; ao = np.stack([ao[:, i // 2] if i % 2 == 0 else (ao[:, i // 2] + ao[:, i // 2 + 1]) / 2 for i in range(K)], 1)
SUN = np.array([.45, -.55, .70]); SUN = (SUN / np.linalg.norm(SUN)).astype(np.float32)
sun = np.stack([march(pos[:, i], SUN, [.0022, .005, .009, .015, .024], .20) for i in (4, 6, 8)], 1).mean(1)
gr = [np.gradient(curl, axis=i) for i in range(3)]; mid = pos[:, 5]; dg = -np.stack([at(x, mid) for x in gr], 1); mag = np.linalg.norm(dg, axis=1, keepdims=True); dg = dg / np.maximum(mag, 1e-6) * np.clip(mag / np.percentile(mag, 60), 0, 1)
wl = np.clip(H['w'][:, 6] + H['w'][:, 7], 0, 1)[:, None]; tipd = fur.nrm(pos[:, -1] - pos[:, 0]); N = fur.nrm(H['nor'] * (.75 - .35 * wl) + dg * (.85 - .25 * wl) + tipd * (.25 + .35 * wl))
print('light', np.percentile(ao, [2, 25, 50, 75, 98]).round(3), np.percentile(sun, [5, 25, 50, 75, 95]).round(3), round(time.time() - t0, 1))

# ---- 저장
buf, idx = [], {}
def put(name, a):
    a = np.ascontiguousarray(a); s = sum(len(x) for x in buf); buf.append(a.tobytes()); pad = -len(buf[-1]) % 8; buf[-1] += b'\0' * pad; idx[name] = [str(a.dtype), s, a.size]
Y = lambda q: np.stack([q[..., 0], q[..., 2], -q[..., 1]], -1)                     # 블렌더 → three.js
lo3, sz3 = np.array([-.15, -.01, -.30]), np.array([.30, .46, .66])
root = Y(H['root']); dl = Y(pos) - root[:, None]; ext = np.abs(dl).max((1, 2)); ext = np.maximum(ext, .001)
u16 = lambda x: np.clip(np.round(x * 65535), 0, 65535).astype(np.uint16); u8 = lambda x: np.clip(np.round(x * 255), 0, 255).astype(np.uint8); i8 = lambda x: np.clip(np.round(x * 127), -127, 127).astype(np.int8)
fur_arrays = {}
def putf(name, a): fur_arrays[name] = np.ascontiguousarray(a)
putf('root', np.c_[u16((root - lo3) / sz3), u16(ext / .12)])
q = np.clip(np.round((dl / ext[:, None, None] * .5 + .5) * 510), 0, 511).astype(np.uint32); aq = np.clip(ao / .62 * 31 + r.random((m, 1)) - .5, 0, 31).round().astype(np.uint32)
putf('pts', (q[..., 0] | q[..., 1] << 9 | q[..., 2] << 18 | aq << 27).astype(np.uint32))
putf('col', np.c_[u8(np.sqrt(H['col'])), u8(wid / .001)])
W = rig.bones(H['root']); bi, bw = rig.top3(W); br = rig.breath(H['root']); putf('bone', np.c_[bi, u8(np.clip(H['droop'], 0, 1))]); putf('wgt', np.c_[u8(bw[:, :2]), u8(br), u8(H['over'] * 1.)])
putf('nor', np.c_[i8(Y(N)), i8(sun)])
# 피부·발톱·이빨은 뼈를 따라 휘고, 코·눈·눈꺼풀은 머리에 고정
from scipy.spatial import cKDTree
hgt = ((pos - H['root'][:, None]) * H['nor'][:, None]).sum(2).max(1); dd, j = cKDTree(H['root']).query(S['p'], k=12); S['h'] = np.where(dd[:, 0] < .006, np.median(hgt[j], 1), 0)
aos = np.zeros(len(S['p']), np.float32); tw = 0
for d in dirs: w = .55 + .45 * d[2]; aos += w * np.clip((S['n'] @ d) * 3 + .4, 0, 1) * march(S['p'] + S['n'] * .003, d, [.004, .008, .014, .024, .040, .064], .15); tw += w * .55
S['ao'] = aos / tw
vs, fs, off = [], [], 0
for k in ('Skin', 'Claws', 'Teeth'):
    X = M[k]; nn = len(X['p']); W = rig.bones(X['p'])
    if k == 'Claws': X['c'][:] = (.03, .026, .025); X['h'] = np.zeros(nn); X['ao'] = np.full(nn, .7)
    if k == 'Teeth': X['c'][:] = (.6, .55, .46); X['h'] = np.zeros(nn); X['ao'] = np.full(nn, .5); W[:] = 0; W[:, rig.ID['jaw']] = 1
    bi, bw = rig.top3(W); vs.append((Y(X['p']), Y(X['n']), X['c'][:, :3], bi, bw, rig.breath(X['p']) * (k == 'Skin'), X['h'], X['ao'])); fs.append(X['i'] + off); off += nn
v = [np.concatenate([x[i] for x in vs]) for i in range(8)]
put('sPos', v[0].astype(np.float32)); put('sNor', np.c_[i8(v[1]), np.zeros(len(v[1]), np.int8)]); put('sCol', np.c_[u8(np.sqrt(v[2])), u8(v[7])]); put('sBone', np.c_[v[3], np.zeros(len(v[3]), np.uint8)]); put('sWgt', np.c_[u8(v[4][:, :2]), u8(v[5]), u8(v[6] / .05)]); put('sIdx', np.concatenate(fs).ravel())
for k in ('Nose', 'Eye', 'EyeRim'): X = M[k]; put(k + 'P', Y(X['p']).astype(np.float32)); put(k + 'N', Y(X['n']).astype(np.float32)); put(k + 'I', X['i'].ravel()); k == 'Eye' and put('EyeC', X['c'][:, :3].astype(np.float32))
first = min(m, FIRST)
for k, x in fur_arrays.items(): put(k, x[:first])
def save(path, meta):
    hd = json.dumps(meta).encode(); hd += b' ' * (-(len(hd) + 4) % 8); raw = struct.pack('<I', len(hd)) + hd + b''.join(buf); z = gzip.compress(raw, 6); open(path, 'wb').write(z); print(path, 'raw', len(raw) // 1024, 'KB  gz', len(z) // 1024, 'KB', round(time.time() - t0, 1))
save(out + '/dog.bin', dict(K=K, strands=first, full=m, lo=lo3.tolist(), size=sz3.tolist(), sun=[float(SUN[0]), float(SUN[2]), float(-SUN[1])], bones=[dict(name=n, parent=rig.P[n], at=[rig.J[n][0], rig.J[n][2], -rig.J[n][1]]) for n in rig.NAMES], arrays=idx))
if first < m:
    buf, idx = [], {}
    for k, x in fur_arrays.items(): put(k, x[first:])
    save(out + '/dog-more.bin', dict(strands=m - first, arrays=idx))
