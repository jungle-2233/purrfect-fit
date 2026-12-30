"""사진의 작은 칸마다 특징을 내는 모델(DINOv2). Apache-2.0"""

from functools import cache

import numpy as np
import torch
from dog_look.gpu import DEVICE, run
from transformers import AutoModel

NAME = "facebook/dinov2-base"
REVISION = "f9e44c814b77203eaa57a6bdbbd535f21ede1415"  # 모델이 바뀌어도 결과가 같게 고정한다
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
CELL = 14  # 모델이 한 칸으로 보는 크기(px)


@cache
def dino_model():
    return AutoModel.from_pretrained(NAME, revision=REVISION).eval().to(DEVICE)


@torch.no_grad()
def features(im, inside):
    """그림을 14px 칸으로 나눈 칸마다의 특징(길이 1). inside(강아지 자리, 그림과 같은 크기)에 걸친 칸만 낸다. 나머지는 0이다.
    배경은 아홉 칸에 한 칸만 보여 줘도 답이 거의 같고(코사인 0.98) 그만큼 빠르다. 배경을 다 빼면 답이 거칠어져 털에 얼룩이 진다"""
    a = (np.asarray(im, np.float32) / 255 - MEAN) / STD
    h = len(a) // CELL
    on = inside.reshape(h, CELL, h, CELL).any((1, 3))
    look = on.copy()
    look[::3, ::3] = True
    model = dino_model()

    def see(pixels, cells):
        x = model.embeddings(pixels)[:, cells]
        x = model.layernorm(model.encoder(x).last_hidden_state)[0, 1:]
        return torch.nn.functional.normalize(x, dim=1)

    cells = np.flatnonzero(np.r_[True, look.ravel()])  # 맨 앞은 그림 전체를 보는 칸이다
    seen = run(see, torch.from_numpy(a).permute(2, 0, 1)[None], torch.from_numpy(cells))
    out = np.zeros((h, h, seen.shape[1]), np.float32)
    out[look] = seen.numpy()
    out[~on] = 0
    return out
