"""털 심기: 한 올 = 점 K개. 가까운 올끼리 같은 곡선으로 말아 곱슬 뭉치를 만들고, 머리는 미용한 겉모양(hull)에 맞춰 길이를 자른다."""
import numpy as np
from scipy.spatial import cKDTree
from shape import *
nrm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def hull(p):
    q = fold(p)
    h = ell(q, (0, -.188, .347), (.074, .072, .067))
    h = smin(h, ell(q, (.030, -.222, .306), (.040, .046, .041)), .03)
    h = smin(h, ell(q, (0, -.261, .2995), (.049, .042, .0385)), .015)
    h = smin(h, ell(q, (0, -.244, .276), (.039, .042, .029)), .02)
    return h
#        길이  곱슬반지름 감긴수 세움 처짐 뭉치간격 뭉침  굵기(mm)  밀도(올/mm²)
PAR = {'torso': (.0230, .0030, 1.9, .52, .06, .0060, .97, .095, 1.5), 'neck': (.0235, .0030, 1.9, .55, .06, .0060, .96, .095, 1.5),
       'leg': (.0200, .0028, 1.8, .55, .06, .0056, .97, .095, 1.6), 'paw': (.0130, .0021, 1.4, .6, .08, .0046, .92, .085, 2.2),
       'skull': (.0260, .0019, 1.6, 1.2, .02, .0048, .66, .080, 1.8), 'muzzle': (.0210, .0022, 1.5, .85, .16, .0052, .76, .080, 2.6),
       'ear': (.0560, .0028, 1.9, .85, .85, .0066, .80, .085, 2.3), 'tail': (.0880, .0046, 2.0, .95, .95, .0072, .86, .085, 6.5)}
TAB = np.array([PAR[n] for n in PARTS], np.float32)
def grow(D, scale=1., K=12, seed=3, mult=None):
    r = np.random.default_rng(seed); P, N, F = D['p'], D['n'], D['tri'][D['skin']]; U = D['tuv'][D['skin']]
    a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]; ar = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2 * 1e6
    cen = (a + b + c) / 3; wf = weights(cen); den = wf @ (TAB[:, 8] * (1 if mult is None else np.array(mult, np.float32))) * scale
    q = fold(cen); fn = nrm(N[F].mean(1))
    # 성긴 곳: 배 아래·사타구니, 귀 안쪽, 겨드랑이 / 없는 곳: 눈, 입안, 코, 발바닥
    belly = wf[:, 0] * step(-.35, -.9, fn[:, 2]); groin = belly * step(.02, .09, cen[:, 1]); den *= 1 - .45 * belly - .42 * groin
    inner = wf[:, 6] * step(.1, -.4, fn[:, 0] * np.sign(cen[:, 0])) * step(.355, .34, cen[:, 2]); den *= 1 - .75 * inner
    de = np.linalg.norm(q - EYE, axis=1); den *= step(.0106, .0120, de)
    mo = ell(q, (0, -.262, .2835), (.0165, .042, .0060), rx(-13)); den *= step(.0004, .0022, mo) + (wf[:, 5] < .3)
    den *= step(.0100, .0130, np.linalg.norm((q - NOSE - V(0, .002, 0)) * V(.95, .8, 1.1), axis=1)); den *= np.where(fn[:, 2] < -.6, step(.004, .009, cen[:, 2]), 1)
    den = np.clip(den, 0, None); e = ar * den; n = r.poisson(e); fi = np.repeat(np.arange(len(F)), n); m = len(fi)
    u, v = r.random(m), r.random(m); s = u + v > 1; u[s], v[s] = 1 - u[s], 1 - v[s]; bc = np.stack([1 - u - v, u, v], 1).astype(np.float32)
    root = (P[F[fi]] * bc[..., None]).sum(1); nor = nrm((N[F[fi]] * bc[..., None]).sum(1)); uv = (U[fi] * bc[..., None]).sum(1)
    w = weights(root); T = w @ TAB; q = fold(root); sg = np.where(root[:, 0] < 0, -1, 1)
    de = np.linalg.norm(q - EYE, axis=1); hd = np.clip(w[:, 4] + w[:, 5], 0, 1)
    # 결 방향
    fl = np.zeros((m, 3), np.float32)
    fl += (w[:, 0] + w[:, 1] * .8)[:, None] * V(0, .55, -.45); fl += (w[:, 2] + w[:, 3])[:, None] * V(0, .1, -.9)
    rad = nrm(root - V(0, -.262, .322)); fl += hd[:, None] * (rad * V(1, .6, 1) + V(0, 0, -.1)); fl += w[:, 4:5] * V(0, -.25, .15)
    fl += w[:, 6:7] * (np.stack([sg * .50, np.zeros(m), np.full(m, -.7)], 1))
    td = nrm(root - V(0, .165, .315)); fl += w[:, 7:8] * (nor * .9 + td * V(1, .9, .5) + V(0, .1, .35))
    ny = np.abs(root[:, 0]); mz = w[:, 5] * step(.0, .02, NOSE[2] + .004 - root[:, 2]); fl += mz[:, None] * V(0, .1, -.8)      # 윗입술 수염은 아래로
    ne = step(.028, .0115, de)[:, None] * hd[:, None] * np.where(q[:, 2] > EYE[2] + .004, .55, 1)[:, None]; away = nrm(q - EYE - V(0, .004, 0)); away[:, 0] *= sg
    fl = fl * (1 - ne) + ne * away * 1.3
    tan = fl - (fl * nor).sum(1, keepdims=True) * nor * .7
    d = nrm(nor * (T[:, 3:4] * (1 - .55 * ne)) + tan * .85)
    # 길이
    L = T[:, 0] * r.normal(1, .10, m).clip(.6, 1.4)
    t = np.zeros(m, np.float32); hs = hd > .25
    x = root[hs].copy(); tt = np.zeros(hs.sum(), np.float32)
    for _ in range(14): g = hull(x); tt += np.clip(-g, -.004, .02) * .9; x = root[hs] + d[hs] * tt[:, None]
    tt = np.clip(tt * 1.10, .005, .050) * r.normal(1, .055, len(tt)); k = hd[hs]; L[hs] = L[hs] * (1 - k) + tt * k
    L *= 1 - ne[:, 0] * .70; brow = np.exp(-((q[:, 2] - .352) / .010) ** 2) * (np.abs(q[:, 0] - .026) < .02) * (root[:, 1] < -.215) * w[:, 4]; L *= 1 + .0 * brow
    dn = np.linalg.norm(q - NOSE, axis=1); L *= .38 + .62 * step(.012, .027, dn)
    br = hd * step(-.225, -.245, root[:, 1]) * step(.022, .010, q[:, 0]) * (root[:, 2] > .312); L *= 1 - .18 * br                # 콧등·미간은 짧게
    innr = w[:, 6] * step(.1, -.4, nor[:, 0] * sg) * step(.355, .34, root[:, 2]); L *= 1 - .6 * innr
    bl = w[:, 0] * step(-.35, -.9, nor[:, 2]) * step(.02, .09, root[:, 1]); L *= 1 - .55 * bl
    L *= np.where(w[:, 6] > .5, .75 + .45 * step(.36, .31, root[:, 2]), 1)
    fly = r.random(m) < .05; L[fly] *= 1 + .22 * r.random(fly.sum())
    # 뭉치: 무작위 중심 중 가장 가까운 것에 속함 (큰 뭉치 → 작은 뭉치)
    tree = cKDTree(root); taken = np.zeros(m, bool); cid = np.zeros(m, np.int64); sp = T[:, 5]
    pick = r.random(m) < np.clip(1 / (np.maximum(T[:, 8] * scale, .3) * (sp * 1000) ** 2 * .75), 0, 1)
    cs = np.flatnonzero(pick); dd, j = cKDTree(root[cs]).query(root + r.normal(0, .0006, root.shape)); cid = cs[j]; tight = np.exp(-(dd / (sp * 1.6)) ** 4)
    sc = np.flatnonzero(r.random(m) < pick * .12); 
    _, j2 = cKDTree(root[sc]).query(root); big = j2
    tv = np.linspace(0, 1, K, dtype=np.float32)
    g = np.zeros((m, 3), np.float32); g[:, 2] = -1; g += w[:, 6:7] * np.stack([sg * .12, np.zeros(m), np.zeros(m)], 1); g -= 0
    dro = T[:, 4:5]; jit = r.normal(0, 1, (m, 3)).astype(np.float32)
    d1 = nrm(d + jit * .10 + jit[big] * .16)
    te = np.ones(m, np.float32); L0 = L
    def path(i):
        dd = d1[i][:, None] * tv[None, :, None] + (g[i] * dro[i])[:, None] * (tv ** 2.0)[None, :, None] * 1.0
        ln = np.linalg.norm(np.diff(dd, axis=1), axis=-1).sum(1); t_ = tv[None] * te[i][:, None]; dd = d1[i][:, None] * t_[..., None] + (g[i] * dro[i])[:, None] * (t_ ** 2)[..., None]; return dd / ln[:, None, None] * L0[i][:, None, None]
    ei = np.flatnonzero(w[:, 6] > .4); ep = path(ei) + root[ei][:, None]                       # 귀도 둥글게 미용: 겉모양 밖으로 나가는 곳에서 자름
    eo = ell(fold(ep), (.084, -.176, .3320), (.033, .049, .045)); ex = np.where((eo > 0).any(1) & (eo[:, 1] < .0), (eo > 0).argmax(1), K - 1) / (K - 1); te[ei] = np.where(root[ei, 2] > .352, 1, np.clip(ex * r.normal(1.02, .05, len(ei)), .30, 1))
    L = L * te; own = path(np.arange(m)) ; cen = path(cid); cen = cen * (L / np.maximum(L[cid], 1e-4))[:, None, None].clip(.6, 1.5)
    kp = (T[:, 6] * tight * np.where(fly, .25, 1) * r.uniform(.75, 1.05, m))[:, None] * (tv[None] ** .45)
    off = (root - root[cid])[:, None]                                    # 뭉치 중심과의 차이가 끝으로 갈수록 줄어듦
    pos = own * (1 - kp[..., None]) + (cen - off * .86) * kp[..., None]
    # 말림: 뭉치마다 같은 위상
    h = nrm(d1[cid]); e1 = nrm(np.cross(h, V(.31, .92, .23))); e2 = np.cross(h, e1)
    ph = r.uniform(0, 6.283, m)[cid] + r.normal(0, .22, m) + np.where(fly, r.normal(0, 1.3, m), 0); hand = np.where(r.random(m) < .5, 1, -1)[cid]
    R = T[:, 1] * r.uniform(.65, 1.35, m)[cid] * r.normal(1, .10, m) * np.clip(L / np.maximum(T[:, 0], 1e-4), .15, 1.15) * (1 - .8 * ne[:, 0]); R = np.minimum(R, L * .17)
    turn = T[:, 2] * r.uniform(.7, 1.3, m)[cid] * r.normal(1, .05, m); an = ph[:, None] + hand[:, None] * 6.283 * turn[:, None] * tv
    amp = R[:, None] * np.clip(tv * 3, 0, 1); c0, s0 = np.cos(ph)[:, None], np.sin(ph)[:, None]; ramp = np.clip(tv * 3, 0, 1)
    pos = pos + (amp * (np.cos(an) - c0 * (1 - ramp)))[..., None] * e1[:, None] + (amp * (np.sin(an) - s0 * (1 - ramp)))[..., None] * e2[:, None]
    pos = pos + root[:, None]; pos[:, 0] = root
    # 피부 속·바닥 아래로 들어간 점은 밀어냄
    fl_ = pos.reshape(-1, 3); f_ = sdf(fold(fl_)); bad = np.flatnonzero((f_ < .0008) & (np.tile(np.arange(K), m) > 0))
    if len(bad): fl_[bad] += grad(lambda z: sdf(fold(z)), fl_[bad]) * (.0012 - f_[bad])[:, None]
    # 눈알을 가리는 털 치우기
    for s in (-1, 1):
        c = EYE * V(s, 1, 1); G = GAZE * V(s, 1, 1); rel = fl_ - c; al = rel @ G; perp = rel - al[:, None] * G; pl = np.linalg.norm(perp, axis=1); pr = np.where(perp[:, 2] > 0, .0070, .0086); i = np.flatnonzero((al > 0) & (al < .035) & (pl < pr) & (np.abs(fl_[:, 0]) > .008))
        fl_[i] += perp[i] / np.maximum(pl[i], 1e-5)[:, None] * ((pr[i] - pl[i]) * (.35 + .65 * np.clip(pl[i] / pr[i], 0, 1)))[:, None]
    keep = np.ones(m, bool)                                             # 그래도 눈동자를 지나가는 올은 뽑음
    for s in (-1, 1):
        G = GAZE * V(s, 1, 1)
        for cam in (G, V(0, -1, .05)):
            cam = cam / np.linalg.norm(cam); rel = fl_ - EYE * V(s, 1, 1) - G * .004; al = rel @ cam; pl = np.linalg.norm(rel - al[:, None] * cam, axis=1); keep &= ~((al > 0) & (al < .03) & (pl < .0071)).reshape(m, K).any(1)
    over = ((np.abs(fl_[:, 0]) < .0165) & (fl_[:, 1] < -.262) & (fl_[:, 2] < .2790) & (fl_[:, 2] > .245)).reshape(m, K).any(1)      # 혀가 나올 때만 비켜야 하는 올(표시만 하고 남김)
    fl_[:, 2] = np.maximum(fl_[:, 2], .0006); pos = fl_.reshape(m, K, 3)
    # 색(선형): 몸은 흰색, 귀·꼬리는 상아색, 눈물 자국·입가는 옅은 갈색
    white, ivory = V(.90, .875, .84), V(.86, .79, .68)
    c = np.repeat(white[None], m, 0); c = c + (ivory - c) * (np.clip(w[:, 6] * .75 + w[:, 7] * .65, 0, 1))[:, None]
    ic = np.linalg.norm((q - EYE - V(-.010, -.004, -.004)) * V(1, 1, .9), axis=1); st = step(.015, .004, ic) * .62 * hd; c = c + (V(.36, .25, .20) - c) * st[:, None]
    ey = step(.0155, .0115, de) * .55 * hd; c = c + (V(.22, .15, .13) - c) * ey[:, None]
    ms = step(.010, .001, mo_ := ell(q, (0, -.262, .2835), (.0165, .042, .0060), rx(-13))) * .30 * w[:, 5] * (dn > .014); c = c + (V(.62, .47, .36) - c) * ms[:, None]
    c = c * (1 + r.normal(0, .035, m)[:, None] + (r.normal(0, .03, m)[cid])[:, None]); c = c.clip(.01, .96)
    rad = T[:, 7] * 1e-3 * r.normal(1, .12, m).clip(.6, 1.4)
    return {k: v[keep].astype(np.float32) for k, v in dict(pos=pos, col=c, rad=rad, root=root, nor=nor, w=w, over=over, len=L, droop=T[:, 4]).items()}
