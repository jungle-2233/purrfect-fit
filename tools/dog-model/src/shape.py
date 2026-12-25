"""강아지 몸의 모양(거리 함수). 단위 m, 앞 = -Y, 위 = +Z, 바닥 z=0."""
import numpy as np

def V(*a): return np.array(a, np.float32)
def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
def smax(a, b, k): return -smin(-a, -b, k)
def ell(p, c, r, rot=None):
    q = p - V(*c)
    if rot is not None: q = q @ rot.astype(np.float32)
    r = V(*r); a = np.linalg.norm(q / r, axis=-1); b = np.linalg.norm(q / (r * r), axis=-1)
    return a * (a - 1) / np.maximum(b, 1e-6)
def cone(p, a, b, ra, rb):
    a, b = V(*a), V(*b); ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)
def rx(d):
    a = np.radians(d); c, s = np.cos(a), np.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def ry(d):
    a = np.radians(d); c, s = np.cos(a), np.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])

EYE = V(.0258, -.2362, .3330); EYE_R = .0100
GAZE = V(.36, -1, .03); GAZE = GAZE / np.linalg.norm(GAZE)
NOSE = V(0, -.300, .3035)
TAIL = np.array([[0, .165, .262], [0, .190, .285], [0, .202, .318], [0, .192, .348], [0, .168, .362]], np.float32)
TAIL_R = [.0125, .0105, .009, .0075, .005]
PARTS = ['torso', 'neck', 'leg', 'paw', 'skull', 'muzzle', 'ear', 'tail']

def fold(p): q = p.copy(); q[..., 0] = np.abs(q[..., 0]); return q

def parts(p):
    """p: (...,3), x는 접힌 값(>=0). 부위별 거리"""
    d = {}
    t = ell(p, (0, -.105, .214), (.054, .084, .070))
    t = smin(t, ell(p, (0, .010, .233), (.047, .115, .050)), .05)
    t = smin(t, ell(p, (0, .110, .238), (.050, .070, .052)), .05)
    t = smin(t, ell(p, (.034, -.100, .215), (.024, .040, .055)), .03)       # 어깨뼈
    d['torso'] = t
    d['neck'] = smin(cone(p, (0, -.115, .245), (0, -.172, .315), .049, .036), cone(p, (0, -.150, .215), (0, -.190, .300), .035, .026), .03)
    f = cone(p, (.040, -.112, .205), (.044, -.092, .150), .029, .021)
    f = smin(f, cone(p, (.044, -.092, .150), (.042, -.110, .052), .0205, .0135), .02)
    f = smin(f, cone(p, (.042, -.110, .052), (.042, -.116, .022), .0140, .0135), .012)
    h = ell(p, (.034, .112, .200), (.029, .050, .062), rx(-12))
    h = smin(h, cone(p, (.040, .098, .165), (.044, .108, .135), .032, .025), .03)
    h = smin(h, cone(p, (.044, .108, .135), (.044, .166, .086), .024, .0145), .025)
    h = smin(h, cone(p, (.044, .168, .086), (.044, .161, .026), .0140, .0128), .012)
    d['leg'] = np.minimum(f, h)
    def paw(y):
        b = ell(p, (.043, y, .0155), (.0175, .021, .0145))
        for tx, ty in ((-.0125, -.012), (-.0045, -.019), (.0045, -.019), (.0125, -.012)):
            b = smin(b, ell(p, (.043 + tx, y + ty, .0110), (.0063, .0110, .0098)), .004)
        return smax(b, -(p[..., 2] - .001), .003)
    d['paw'] = np.minimum(paw(-.124), paw(.150))
    # 머리: 두개골, 이마, 눈썹뼈, 광대
    s = ell(p, (0, -.188, .338), (.043, .052, .043))
    s = smin(s, ell(p, (0, -.215, .347), (.033, .030, .028)), .02)
    s = smin(s, ell(p, (.024, -.226, .347), (.013, .012, .009)), .012)
    s = smin(s, ell(p, (.033, -.212, .314), (.016, .026, .016)), .018)
    d['skull'] = s
    m = cone(p, (0, -.225, .318), (0, -.284, .3035), .0225, .0155)
    m = smin(m, ell(p, (.0095, -.277, .2965), (.0125, .019, .0115)), .008)    # 윗입술 두 볼록이
    m = smin(m, ell(p, (.0170, -.250, .3005), (.0120, .026, .0125)), .01)
    j = cone(p, (0, -.205, .288), (0, -.263, .2705), .0165, .0100)            # 벌어진 아래턱
    j = smin(j, cone(p, (.020, -.205, .296), (.007, -.262, .2715), .0110, .0075), .01)
    mm = smin(m, j, .006)
    mouth = ell(p, (0, -.262, .2835), (.0165, .042, .0060), rx(-13))
    mm = smax(mm, -mouth, .003)
    d['muzzle'] = mm
    # 귀: 얇은 판을 옆으로 늘어뜨림
    e = ell(p, (.0585, -.178, .3370), (.0055, .0255, .0350), ry(-16) @ rx(6))
    e = smin(e, ell(p, (.041, -.180, .3620), (.014, .018, .008), ry(28)), .012)
    d['ear'] = e
    T = [cone(p, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1]) for i in range(4)]
    t = T[0]
    for q in T[1:]: t = smin(t, q, .006)
    d['tail'] = t
    return d

def lids(p):
    ball = np.linalg.norm(p - EYE, axis=-1) - (EYE_R + .0016)
    q = p - EYE; f = q @ GAZE; side = np.cross(GAZE, V(0, 0, 1)); side /= np.linalg.norm(side); up = np.cross(side, GAZE)
    a, b = q @ side, q @ up
    open_ = np.maximum(np.sqrt((a / .0090) ** 2 + (b / .0072) ** 2) - 1, -f / .004) * .0085
    return ball, open_

def sdf(p):
    d = parts(p)
    b = smin(d['torso'], d['neck'], .045)
    b = smin(b, d['leg'], .022); b = smin(b, d['paw'], .008)
    b = smin(b, d['tail'], .014)
    hd = smin(d['skull'], d['muzzle'], .020)
    ball, op = lids(p)
    hd = smin(hd, ball, .006); hd = smax(hd, -op, .0015)
    hd = smin(hd, d['ear'], .007)
    b = smin(b, hd, .022)
    return smax(b, -op, .0015)

def grad(f, p, e=4e-4):
    g = np.stack([f(p + V(*(e if i == k else 0 for i in range(3)))) - f(p - V(*(e if i == k else 0 for i in range(3)))) for k in range(3)], -1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)

def weights(p, k=.006):
    d = parts(fold(p)); D = np.stack([d[n] for n in PARTS], -1)
    w = np.exp(-(D - D.min(-1, keepdims=True)) / k); return w / w.sum(-1, keepdims=True)

