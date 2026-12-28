"""사진의 작은 칸마다 특징을 내는 모델(DINOv2). Apache-2.0"""

from concurrent.futures import ThreadPoolExecutor
from functools import cache

import numpy as np
import torch
from transformers import AutoModel

NAME = "facebook/dinov2-base"
REVISION = "f9e44c814b77203eaa57a6bdbbd535f21ede1415"  # 모델이 바뀌어도 결과가 같게 고정한다
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
# 이 컴퓨터의 코어 수. 서버가 하나 줄이기 전에 이 파일을 불러와야 맞게 센다
CORES = torch.get_num_threads()


@cache
def dino_model():
    return AutoModel.from_pretrained(NAME, revision=REVISION).eval()


def each(f, items):
    """그림마다 f(AI로 보는 일)를 동시에 한다. 답은 차례로 할 때와 같다.
    한 장에 코어를 하나씩만 쓴다. 여럿이 나눠 쓰면 다른 프로그램이 돌 때 서로 기다리느라 몇 배 느려진다"""
    items = list(items)
    team = min(len(items), CORES)
    with ThreadPoolExecutor(team, initializer=torch.set_num_threads, initargs=(1,)) as pool:
        return list(pool.map(f, items))
