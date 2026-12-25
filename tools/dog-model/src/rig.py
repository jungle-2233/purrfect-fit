"""강아지 뼈대: 관절 위치(블렌더 좌표, 앞=-Y 위=+Z)와 점마다 어떤 뼈를 따라갈지."""
import numpy as np
from shape import *
J = {'pelvis': (0, .105, .245), 'spine': (0, .040, .245), 'chest': (0, -.040, .243), 'neck1': (0, -.108, .245), 'neck2': (0, -.140, .278), 'head': (0, -.168, .312),
     'jaw': (0, -.206, .2985), 'earL': (.046, -.180, .362), 'earR': (-.046, -.180, .362)}
P = {'pelvis': None, 'spine': 'pelvis', 'chest': 'spine', 'neck1': 'chest', 'neck2': 'neck1', 'head': 'neck2', 'jaw': 'head', 'earL': 'head', 'earR': 'head'}
for i in range(4): J[f'tail{i}'] = tuple(float(v) for v in TAIL[i]); P[f'tail{i}'] = f'tail{i-1}' if i else 'pelvis'
FRONT = [('scap', (.030, -.080, .255)), ('upper', (.040, -.118, .200)), ('fore', (.044, -.090, .150)), ('fmeta', (.042, -.110, .052)), ('fpaw', (.042, -.116, .022))]
HIND = [('thigh', (.036, .108, .212)), ('shin', (.043, .098, .142)), ('hmeta', (.044, .167, .086)), ('hpaw', (.044, .161, .025))]
for s, k in ((1, 'L'), (-1, 'R')):
    for chain, top in ((FRONT, 'chest'), (HIND, 'pelvis')):
        prev = top
        for n, j in chain: J[n + k] = (s * j[0], j[1], j[2]); P[n + k] = prev; prev = n + k
NAMES = list(J); ID = {n: i for i, n in enumerate(NAMES)}

def chain(p, joints, r):
    """관절을 지나갈수록 다음 뼈로 넘어가는 비율. joints[0]은 시작점(항상 따라감)"""
    joints = [V(*j) for j in joints]; t = []
    for i in range(1, len(joints)):
        a = joints[i] - joints[i - 1]; b = joints[min(i + 1, len(joints) - 1)] - joints[i] if i + 1 < len(joints) else a
        n = a / np.linalg.norm(a) + (b / np.linalg.norm(b) if np.linalg.norm(b) > 0 else 0); n /= np.linalg.norm(n)
        rr = r[i - 1] if isinstance(r, (list, tuple)) else r; t.append(step(-rr, rr, (p - joints[i]) @ n))
    out = []; k = np.ones(len(p), np.float32)
    for x in t: out.append(k * (1 - x)); k = k * x
    return np.stack(out + [k], -1)

def bones(p):
    """p (n,3) → (n, 뼈 수) 비율"""
    q = fold(p); d = parts(q); W = np.zeros((len(p), len(NAMES)), np.float32); L = p[:, 0] >= 0
    head = np.minimum(np.minimum(d['skull'], d['muzzle']), d['ear'])
    def share(items):
        D = np.stack([a for a, _ in items], -1); k = np.array([b for _, b in items]); w = np.exp(-(D - D.min(-1, keepdims=True)) / k); return (w / w.sum(-1, keepdims=True)).T
    tors, neck, hd, leg, tail = share([(d['torso'], .012), (d['neck'], .012), (head - .002, .009), (np.minimum(d['leg'], d['paw']), .011), (d['tail'], .006)])
    y, z = p[:, 1], p[:, 2]
    # 몸통: 골반 - 허리 - 가슴
    a = step(.095, .035, y); b = step(.000, -.070, y); tb = np.stack([1 - a, a * (1 - b), a * b], -1)
    for i, n in enumerate(('pelvis', 'spine', 'chest')): W[:, ID[n]] += tors * tb[:, i]
    # 목
    c = chain(p, [(0, -.06, .235), J['neck1'], J['neck2'], J['head'], (0, -.20, .345)][:4], [.030, .026, .022]); low = step(.200, .245, z)
    c[:, 0] += c[:, 1:].sum(1) * (1 - low); c[:, 1:] *= low[:, None]
    for i, n in enumerate(('chest', 'neck1', 'neck2', 'head')): W[:, ID[n]] += neck * c[:, i]
    # 머리, 턱, 귀
    zm = .2835 + .23 * (y + .262); jaw = step(.0012, -.0012, z - zm) * step(-.206, -.232, y) * (1 - 0 * z)
    jaw = np.where(y < -.232, step(.0012, -.0012, z - zm), jaw); jaw *= step(-.200, -.215, y)
    e = share([(np.minimum(d['skull'], d['muzzle']), .004), (d['ear'], .004)])[1] * step(.366, .340, z)
    W[:, ID['jaw']] += hd * jaw; W[:, ID['earL']] += hd * (1 - jaw) * e * L; W[:, ID['earR']] += hd * (1 - jaw) * e * ~L; W[:, ID['head']] += hd * (1 - jaw) * (1 - e)
    # 다리
    fr = step(.03, -.01, y)
    cf = chain(q, [j for _, j in FRONT], [.022, .016, .010, .0055]); ch = chain(q, [j for _, j in HIND], [.018, .012, .0055])
    top = step(.165, .225, z)                                # 다리 위쪽은 몸통에도 붙어 있게
    for i, (n, _) in enumerate(FRONT):
        for k, m in (('L', L), ('R', ~L)): W[:, ID[n + k]] += leg * fr * cf[:, i] * m * (1 - .55 * top)
    for i, (n, _) in enumerate(HIND):
        for k, m in (('L', L), ('R', ~L)): W[:, ID[n + k]] += leg * (1 - fr) * ch[:, i] * m * (1 - .55 * top)
    W[:, ID['chest']] += leg * fr * .55 * top; W[:, ID['pelvis']] += leg * (1 - fr) * .55 * top
    # 꼬리
    ct = chain(p, list(TAIL[:4]), .012); ct0 = step(-.004, .016, (p - TAIL[0]) @ ((TAIL[1] - TAIL[0]) / np.linalg.norm(TAIL[1] - TAIL[0])))
    for i in range(4): W[:, ID[f'tail{i}']] += tail * ct[:, i] * ct0
    W[:, ID['pelvis']] += tail * (1 - ct0)
    return W / np.maximum(W.sum(1, keepdims=True), 1e-6)

def top3(W):
    i = np.argsort(-W, 1)[:, :3]; w = np.take_along_axis(W, i, 1); w /= w.sum(1, keepdims=True); return i.astype(np.uint8), w

def breath(p):
    """숨 쉴 때 부푸는 정도 0~1: 갈비뼈가 가장 크고 배로 갈수록 작다"""
    d = parts(fold(p)); t = step(.012, .0, d['torso'] - np.minimum(np.minimum(d['leg'] + .004, d['neck'] + .004), d['tail'] + .01))
    y = p[:, 1]; along = np.where(y < -.03, np.exp(-((y + .03) / .075) ** 2), np.exp(-((y + .03) / .10) ** 2)); return t * along
