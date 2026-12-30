"""AI를 GPU가 있으면 GPU에서, 없으면 CPU에서 돌린다. 어느 쪽인지는 이 파일만 안다.

환경 변수 DOG_DEVICE로 cpu나 cuda를 고를 수 있다. 비워 두면 알아서 고른다.
"""

import os
from collections.abc import Callable

import torch

DEVICE = os.environ.get("DOG_DEVICE") or ("cuda" if torch.cuda.is_available() else "cpu")

# GPU는 빠르게 하려고 숫자를 짧게 줄여 곱하기도 한다. CPU로 만든 3D와 같은 모습이 되게 끈다
torch.backends.cuda.matmul.allow_tf32 = False
torch.backends.cudnn.allow_tf32 = False


def run[T](work: Callable[..., T], *tensors: torch.Tensor) -> T:
    """work(AI를 부르는 함수)에 tensors를 GPU로 옮겨 넣고, 답을 CPU로 가져온다. GPU가 없으면 그냥 부르는 것과 같다"""
    return _bring(work(*(tensor.to(DEVICE) for tensor in tensors)))


def give_back() -> None:
    """다 쓴 GPU 메모리를 돌려준다. 옆에서 함께 만드는 다른 프로세스가 쓸 수 있게 한다"""
    if DEVICE != "cpu":
        torch.cuda.empty_cache()


def _bring(answer):
    if isinstance(answer, tuple):
        return tuple(_bring(one) for one in answer)
    return answer.cpu()
