"""옆모습 사진 → 입력받지 않는 부분의 비율(다리·꼬리·머리·주둥이). 결과는 fit.js의 fitDog(치수, photo)에 넣는다.

사용: python src/photo_ratio.py 오른쪽.jpg 왼쪽.jpg [--debug 그림폴더]
설치: pip install torch transformers scipy pillow   (모델 3개를 처음 한 번 받음, 모두 Apache-2.0, 유료 API 없음)
흐름: 강아지 찾기(RT-DETR) → 오려내기(SAM 2.1) → 관절 찾기(ViTPose++) → 윤곽선에서 재기 → 기본 모형을 같은 방법으로 잰 값과 비교
결과 1 = 기본 모형과 같은 비율. 보여 주는 데만 쓰고 옷 사이즈 판정에는 쓰지 않는다.
"""
import json, sys
import numpy as np, torch
from PIL import Image, ImageDraw, ImageOps
from scipy.ndimage import label
from transformers import AutoProcessor, RTDetrForObjectDetection, Sam2Model, Sam2Processor, VitPoseForPoseEstimation

# 기본 모형 그림(옆, 위로 약 15도)을 이 코드로 잰 값과, 배율을 1 바꿀 때 달라지는 양
BASE = {'legs': (.437, .30), 'tail': (.338, .1425), 'muzzle': (.404, .52)}
HEAD = (.342, .227, .364)
LIMIT = {'legs': (.55, 1.4), 'tail': (.4, 1.4), 'head': (.75, 1.35), 'muzzle': (.4, 1.6)}
ANIMALS = {'dog', 'cat', 'sheep', 'teddy bear', 'horse', 'cow', 'bear'}   # 털 많은 강아지를 다른 동물로 보는 경우가 있음
_m = {}

def models():
    if not _m:
        for k, c, p, n in (('det', RTDetrForObjectDetection, AutoProcessor, 'PekingU/rtdetr_r50vd'), ('seg', Sam2Model, Sam2Processor, 'facebook/sam2.1-hiera-small'), ('pose', VitPoseForPoseEstimation, AutoProcessor, 'usyd-community/vitpose-plus-base')):
            _m[k] = (c.from_pretrained(n).eval(), p.from_pretrained(n))
    return _m

@torch.no_grad()
def find(im):
    m = models(); net, pr = m['det']
    r = pr.post_process_object_detection(net(**pr(images=im, return_tensors='pt')), target_sizes=[(im.height, im.width)], threshold=.2)[0]
    c = [(float(s) * float((b[2] - b[0]) * (b[3] - b[1])), b.tolist()) for s, l, b in zip(r['scores'], r['labels'], r['boxes']) if net.config.id2label[int(l)] in ANIMALS]
    if not c: return None
    b = max(c)[1]; net, pr = m['seg']; i = pr(images=im, input_boxes=[[b]], return_tensors='pt')
    k = pr.post_process_masks(net(**i, multimask_output=False).pred_masks, i['original_sizes'])[0][0, 0].numpy() > 0
    l, n = label(k)
    if not n: return None
    k = l == (np.bincount(l.ravel())[1:].argmax() + 1)
    net, pr = m['pose']; box = np.array([[b[0], b[1], b[2] - b[0], b[3] - b[1]]])
    q = pr.post_process_pose_estimation(net(**pr(im, boxes=[box], return_tensors='pt'), dataset_index=torch.tensor([3])), boxes=[box], threshold=0)[0][0]
    return k, q['keypoints'].numpy().copy(), q['scores'].numpy()

def measure(path, debug=None):
    """사진 한 장. 돌려주는 값: {비율}, [못 쓴 까닭]"""
    im = ImageOps.exif_transpose(Image.open(path)).convert('RGB'); im.thumbnail((1200, 1200)); r = find(im)
    if r is None: return {}, ['강아지를 찾지 못함']
    m, k, s = r; H, W = m.shape
    # 관절 번호: 0코 1·2눈 5·6어깨 11·12엉덩이. 머리가 오른쪽을 보게 뒤집어서 잰다
    sx, hx = k[[5, 6], 0].mean(), k[[11, 12], 0].mean()
    if sx < hx: m, im = m[:, ::-1], ImageOps.mirror(im); k[:, 0] = W - 1 - k[:, 0]; sx, hx = W - 1 - sx, W - 1 - hx
    ys, xs = np.nonzero(m); cut = xs.min() < 3 or xs.max() > W - 4 or ys.min() < 3 or ys.max() > H - 4; g = sx - hx; out, why = {}, []
    if g < .2 * (xs.max() - xs.min()): return {}, ['옆모습이 아님']
    col = lambda x: np.flatnonzero(m[:, int(x)]) if 0 <= x < W else np.array([], int)
    X = [x for x in range(int(hx + g * .25), int(hx + g * .80)) if len(col(x))]; bot = np.array([col(x).max() for x in X]); top = np.array([col(x).min() for x in X])
    thin = bot <= np.percentile(bot, 30); belly, back = np.median(bot[thin]), np.median(top[thin])        # 배(다리 사이)와 등
    y = int(back + (belly - back) * .82); mid = int((sx + hx) / 2); a = b = mid
    while a > 0 and m[y, a]: a -= 1
    while b < W - 1 and m[y, b]: b += 1
    body = b - a                                                                                             # 가슴 앞~엉덩이 뒤
    if cut: why.append('몸이 사진 밖으로 잘려서 다리·꼬리·머리 크기는 못 잼')
    else:
        low = lambda u, v: np.percentile([col(x).max() for x in range(int(u), int(v)) if len(col(x))], 90)
        out['legs'] = ((low(sx - g * .12, sx + g * .15) + low(hx - g * .25, hx + g * .1)) / 2 - belly) / body
        t = (xs < hx + g * .12) & ((ys < back - .02 * body) | ((xs < a) & (ys < belly)))
        if t.sum() > 50: out['tail'] = np.percentile(np.hypot(xs[t] - a - .08 * body, ys[t] - back - .06 * body), 97) / body
    e = 1 if k[1, 0] < k[2, 0] else 2; ex, ey = k[e]
    if min(s[0], s[e]) < .7: why.append('눈·코가 또렷하지 않아 머리·주둥이는 못 잼')
    else:
        f = xs[(ys < belly) & (xs > sx)]; nx = f.max() if len(f) else ex
        th = lambda u, v, q=50: np.percentile([c.max() - c.min() for x in range(int(u), int(v)) if len(c := col(x))], q)
        ha = th(ex - .03 * body, ex + .03 * body); out['muzzle'] = (nx - ex) / ha
        if not cut:
            hb = ey - min(col(x).min() for x in range(int(ex - .22 * body), int(nx)) if len(col(x))); hc = th(ex - .12 * body, ex + .10 * body)
            out['head'] = np.mean([h / body / q for h, q in zip((ha, hb, hc), HEAD)])
    out = {n: float(np.clip(v if n == 'head' else 1 + (v - BASE[n][0]) / BASE[n][1], *LIMIT[n])) for n, v in out.items()}
    if debug:
        A = np.array(im); A[~m] //= 3; im = Image.fromarray(A); d = ImageDraw.Draw(im)
        d.line((0, back, W, back), fill='cyan', width=2); d.line((0, belly, W, belly), fill='yellow', width=2); d.line((a, y, b, y), fill='lime', width=4); d.ellipse((ex - 6, ey - 6, ex + 6, ey + 6), fill='orange'); im.save(debug)
    return out, why

def photo_ratio(paths, debug=None):
    got, notes = {}, []
    for i, p in enumerate(paths):
        r, why = measure(p, f'{debug}/{i + 1}.jpg' if debug else None); notes.append(why)
        for n, v in r.items(): got.setdefault(n, []).append(v)
    return {'photo': {n: round(float(np.mean(v)), 2) for n, v in got.items()}, 'missing': [n for n in LIMIT if n not in got], 'notes': notes}

if __name__ == '__main__':
    a = sys.argv[1:]; d = None
    if '--debug' in a: i = a.index('--debug'); d = a[i + 1]; del a[i:i + 2]
    print(json.dumps(photo_ratio(a, d), ensure_ascii=False))
