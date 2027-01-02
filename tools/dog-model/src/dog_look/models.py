"""사진을 읽는 모델 4개. 처음 한 번만 불러오고 계속 다시 쓴다.

모두 Apache-2.0이고 유료 API는 쓰지 않는다.
"""

import hashlib
import os
import threading
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import contextmanager
from copy import copy
from dataclasses import dataclass
from functools import cache, wraps
from types import SimpleNamespace

import numpy as np
import torch
from PIL import Image
from scipy.ndimage import label
from transformers import (
    AutoModel,
    AutoProcessor,
    RTDetrForObjectDetection,
    Sam2Model,
    Sam2Processor,
    VitPoseForPoseEstimation,
)

from .gpu import DEVICE, run

# 모델이 바뀌어 결과가 달라지지 않게 버전을 고정한다
DETECT = ("PekingU/rtdetr_r50vd", "df939e661d8c52e80608d1ec566561aabd25a4e7")
SEGMENT = ("facebook/sam2.1-hiera-small", "ee5bba1d82bb8749febdf90f45e84b687142ba03")
POSE = ("usyd-community/vitpose-plus-base", "92be54d7a29e42fad47b6e2ca01dd9e685a61e0d")
MATCH = ("google/siglip2-base-patch16-224", "75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2")

# 털 많은 강아지를 다른 동물로 보는 경우가 있다
ANIMALS = {"dog", "cat", "sheep", "teddy bear", "horse", "cow", "bear"}
# 또렷한 강아지 사진은 대개 0.85를 넘었고, 아무것도 없는 잡음 그림도 0.53까지 나왔다
FOUND = 0.6
DETECT_SIDE = 512  # 강아지를 찾을 때 보는 크기. 640일 때와 네모가 같다(65장에서 0.2% 차이)
SEGMENT_SIDE = 1024  # SAM 2가 배운 그림 크기
SEGMENT_MOST = 768  # 이보다 크게 보지 않는다. 1024로 볼 때와 윤곽이 거의 같고(65장에서 겹침 가운데 값 99.2%) 빠르다. 640이면 어두운 다리와 귀를 놓친다
PIECE = 0.05  # 가장 큰 덩어리의 이만큼보다 작은 조각은 버린다
ANIMAL_POSE = 3  # ViTPose++에서 동물 관절을 찾는 번호

# 진짜 코어 수. 컴퓨터가 코어 하나를 둘로 나눠 보여 줘도 하나로 센다
CORES = torch.get_num_threads()
# 혼자 일할 때 쓰는 코어 수. 화면을 그리는 브라우저처럼 같이 도는 프로그램에 하나를 남긴다
ALONE = CORES if (os.cpu_count() or 1) > CORES else max(1, CORES - 1)
# 한 번에 읽는 사진 수. 많을수록 메모리를 더 쓴다. GPU가 있으면 한 마리의 사진 5장을 한꺼번에 읽는다
TEAM = min(os.cpu_count() or 1, 4 if DEVICE == "cpu" else 5)
KEEP = 10  # 답을 기억하는 사진 수

# 관절 번호
NOSE, EYES, EARS, SHOULDERS, PAWS, HIPS = 0, (1, 2), (3, 4), (5, 6), (9, 10), (11, 12)


@dataclass(frozen=True)
class Dog:
    """사진에서 찾은 강아지 한 마리"""

    image: Image.Image
    mask: np.ndarray  # 강아지인 자리가 True
    points: np.ndarray  # 관절 17개의 (x, y)
    scores: np.ndarray  # 관절마다 얼마나 확실한지 0~1
    other: float = 0.0  # 같이 나온 다른 동물 가운데 가장 큰 것의 크기. 이 강아지의 몇 배인지


_one_at_a_time = threading.Lock()


def _load(kind: str):
    with _one_at_a_time:  # 사진 여러 장을 같이 읽다가 같은 모델을 두 번 불러오지 않게 한다
        return _load_once(kind)


@cache
def _load_once(kind: str):
    model, processor, (name, revision) = {
        "detect": (RTDetrForObjectDetection, AutoProcessor, DETECT),
        "segment": (Sam2Model, Sam2Processor, SEGMENT),
        "pose": (VitPoseForPoseEstimation, AutoProcessor, POSE),
        "match": (AutoModel, AutoProcessor, MATCH),
    }[kind]
    return (
        model.from_pretrained(name, revision=revision).eval().to(DEVICE),
        processor.from_pretrained(name, revision=revision),
    )


@torch.no_grad()
def touch(model: torch.nn.Module) -> None:
    """모델 파일을 끝까지 읽어 둔다. 불러오기만 하면 처음 쓸 때 디스크에서 읽느라 첫 사용자가 오래 기다린다."""
    for weight in model.parameters():
        weight.sum()


def load_models() -> None:
    """모델을 미리 불러온다. 서버가 켜질 때 부르면 첫 요청이 느리지 않다."""
    for kind in ("detect", "segment", "pose", "match"):
        touch(_load(kind)[0])


def team(count: int) -> ThreadPoolExecutor:
    """사진 count장을 AI로 같이 볼 스레드들. 두 장부터는 한 장에 코어를 하나씩만 쓴다.
    한 장을 여럿이 나눠 쓰면 서로 기다리느라 느려진다."""
    size = max(1, min(count, TEAM))
    threads = ALONE if size == 1 else 1
    return ThreadPoolExecutor(size, initializer=torch.set_num_threads, initargs=(threads,))


_at_work = 0  # 지금 읽는 사진과 만드는 강아지의 수
_counting = threading.Lock()


@contextmanager
def at_work() -> Iterator[None]:
    """사진 한 장을 읽거나 강아지 한 마리를 만드는 동안 감싼다"""
    global _at_work
    with _counting:
        _at_work += 1
    try:
        yield
    finally:
        with _counting:
            _at_work -= 1


def use_idle_cores() -> None:
    """이 스레드가 다음에 부를 AI가 쓸 코어 수를 정한다. 혼자 일하면 쉬는 코어까지 쓰고, 아니면 하나만 쓴다.
    사진은 한 장씩 오고 끝나는 때도 달라서, AI를 부를 때마다 다시 정한다."""
    torch.set_num_threads(ALONE if _at_work <= 1 else 1)


def each[A, B](work: Callable[[A], B], items: Iterable[A]) -> list[B]:
    """사진(문장)마다 work(AI로 보는 일)를 동시에 한다. 답은 차례로 할 때와 같다."""
    items = list(items)
    with team(len(items)) as pool:
        return list(pool.map(work, items))


def name_of(image: Image.Image) -> bytes:
    """사진의 내용으로 지은 이름. 사진 한 장을 여러 번 물어보고 클수록 오래 걸려서, 한 번 지으면 사진에 적어 둔다.
    그래서 읽기 시작한 사진은 고치면 안 된다"""
    name = getattr(image, "_name", None)
    if name is None:
        text = f"{image.mode} {image.size}".encode()
        name = image._name = hashlib.sha256(text + image.tobytes()).digest()
    return name


def once[B](work: Callable[[Image.Image], B]) -> Callable[[Image.Image], B]:
    """같은 사진은 한 번만 보고 답을 나눠 쓴다. 비슷한 강아지 고르기와 3D 만들기가 같은 사진을 나란히 읽는다."""
    answers: dict[bytes, Future[B]] = {}
    lock = threading.Lock()

    @wraps(work)
    def look(image: Image.Image) -> B:
        key = name_of(image)
        with lock:
            answer = answers.get(key)
            is_mine = answer is None
            if is_mine:
                answer = answers[key] = Future()
                for old in list(answers)[:-KEEP]:
                    del answers[old]
        if is_mine:
            try:
                answer.set_result(work(image))
            except BaseException as error:  # 같이 기다리던 쪽도 풀어 주고, 다음에는 다시 해 본다
                with lock:
                    answers.pop(key, None)
                answer.set_exception(error)
        return answer.result()

    return look


@once
@torch.no_grad()
@at_work()
def find_dog(image: Image.Image) -> Dog | None:
    """가장 크게 나온 강아지 한 마리를 찾아 오려내고 관절을 찾는다. 없으면 None"""
    model, processor = _load("detect")
    use_idle_cores()
    size = {"height": DETECT_SIDE, "width": DETECT_SIDE}
    pixels = processor(images=image, size=size, return_tensors="pt")["pixel_values"]

    def detect(pixels):
        out = model(pixel_values=pixels)
        return out.logits, out.pred_boxes

    logits, boxes = run(detect, pixels)
    result = processor.post_process_object_detection(
        SimpleNamespace(logits=logits, pred_boxes=boxes),
        target_sizes=[(image.height, image.width)],
        threshold=FOUND,
    )[0]
    found = [
        (float(score) * float((box[2] - box[0]) * (box[3] - box[1])), box.tolist())
        for score, kind, box in zip(
            result["scores"], result["labels"], result["boxes"], strict=True
        )
        if model.config.id2label[int(kind)] in ANIMALS
    ]
    if not found:
        return None
    box = max(found)[1]
    other = max((_size(b) for _, b in found if _shared(b, box) < 0.6), default=0) / _size(box)

    # 강아지를 오려내는 일과 관절을 찾는 일은 서로 기다릴 것이 없어 같이 한다
    with ThreadPoolExecutor(1, initializer=torch.set_num_threads, initargs=(1,)) as beside:
        joints = beside.submit(_joints, image, box)
        use_idle_cores()
        mask = _cut_out(image, box)
    if mask is None:
        return None
    points, scores = joints.result()
    return Dog(image, dog_side(mask, box, points, scores), points, scores, other)


def _size(box: Sequence[float]) -> float:
    return max(box[2] - box[0], 0) * max(box[3] - box[1], 0)


def _shared(a: Sequence[float], b: Sequence[float]) -> float:
    """두 네모 가운데 작은 쪽이 얼마나 겹치는지. 같은 강아지의 얼굴과 온몸을 따로 찾을 때가 있다"""
    both = [max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])]
    return _size(both) / max(min(_size(a), _size(b)), 1e-6)


def dog_side(mask, box, points, scores):
    """하얀 배경에 짙은 강아지가 꽉 찬 사진은 배경 쪽이 오려질 때가 있다. 또렷하게 찾은 관절이 거의 다 오려낸 자리 밖에
    있으면 네모 안에서 안과 밖을 바꾼다. 제대로 오려낸 사진은 관절의 40% 넘게 안에 있다"""
    sure = np.round(points[scores > 0.4]).astype(int)
    if len(sure) < 6:
        return mask
    y = np.clip(sure[:, 1], 0, mask.shape[0] - 1)
    x = np.clip(sure[:, 0], 0, mask.shape[1] - 1)
    if mask[y, x].mean() > 0.25:
        return mask
    left, top = (max(int(v), 0) for v in box[:2])
    right, bottom = (int(np.ceil(v)) for v in box[2:])
    other = np.zeros_like(mask)
    other[top:bottom, left:right] = ~mask[top:bottom, left:right]
    pieces, _ = label(other)
    here = np.bincount(pieces[y, x], minlength=1)
    here[0] = 0  # 배경
    return pieces == here.argmax() if here.any() else mask


@cache
def _segmenter(side: int):
    """한 변이 side인 그림을 받는 SAM 2. 숫자(weight)는 원래 모델과 같이 쓰고 크기만 바꾼다"""
    model, processor = (copy(thing) for thing in _load("segment"))
    model._modules = dict(model._modules)
    prompt = model.prompt_encoder = copy(model.prompt_encoder)
    cells = side // model.config.prompt_encoder_config.patch_size
    model.backbone_feature_sizes = [(cells * k, cells * k) for k in (4, 2, 1)]
    prompt.image_embedding_size = (cells, cells)
    prompt.mask_input_size = (cells * 4, cells * 4)
    prompt.input_image_size = side
    processor.image_processor = copy(processor.image_processor)
    processor.image_processor.size = {"height": side, "width": side}
    processor.target_size = side
    return model, processor


def _cut_out(image: Image.Image, box: Sequence[float]) -> np.ndarray | None:
    """네모 안의 강아지 자리. 강아지 둘레만 잘라 보면 배경을 보는 시간이 빠지고, 작게 나온 강아지도 잘 오려진다"""
    left, top, right, bottom = box
    x, y, half = (left + right) / 2, (top + bottom) / 2, max(right - left, bottom - top) * 0.55
    near = [max(int(x - half), 0), max(int(y - half), 0)]
    near += [min(int(x + half) + 1, image.width), min(int(y + half) + 1, image.height)]
    # 강아지가 사진 전체를 넣을 때와 같은 크기로 보이게 한다
    side = SEGMENT_SIDE * 2 * half / max(image.size)
    model, processor = _segmenter(min(max(-int(-side // 64) * 64, 512), SEGMENT_MOST))
    inputs = processor(
        images=image.crop(near),
        input_boxes=[[[left - near[0], top - near[1], right - near[0], bottom - near[1]]]],
        return_tensors="pt",
    )

    def segment(pixels, boxes):
        return model(pixel_values=pixels, input_boxes=boxes, multimask_output=False).pred_masks

    masks = processor.post_process_masks(
        run(segment, inputs["pixel_values"], inputs["input_boxes"]), inputs["original_sizes"]
    )
    pieces, count = label(masks[0][0, 0].numpy() > 0)
    if not count:
        return None
    mask = np.zeros((image.height, image.width), bool)
    # 목줄이 빠져 머리와 몸이 갈라지기도 해서, 가장 큰 덩어리만 남기지 않는다
    sizes = np.bincount(pieces.ravel())
    sizes[0] = 0
    mask[near[1] : near[3], near[0] : near[2]] = (sizes >= PIECE * sizes.max())[pieces]
    return mask


def find_joints(image: Image.Image, mask: np.ndarray, box: Sequence[float]) -> Dog:
    """강아지 자리(mask)와 그 네모(왼쪽, 위, 오른쪽, 아래)를 알 때 관절을 찾는다"""
    return Dog(image, mask, *_joints(image, box))


@torch.no_grad()
def _joints(image: Image.Image, box: Sequence[float]) -> tuple[np.ndarray, np.ndarray]:
    model, processor = _load("pose")
    boxes = [np.array([[box[0], box[1], box[2] - box[0], box[3] - box[1]]])]
    inputs = processor(image, boxes=boxes, return_tensors="pt")

    def look(pixels, kind):
        return model(pixel_values=pixels, dataset_index=kind).heatmaps

    heatmaps = run(look, inputs["pixel_values"], torch.tensor([ANIMAL_POSE]))
    pose = processor.post_process_pose_estimation(
        SimpleNamespace(heatmaps=heatmaps), boxes=boxes, threshold=0
    )[0][0]
    return pose["keypoints"].numpy().copy(), pose["scores"].numpy()


def _unit(found: torch.Tensor) -> np.ndarray:
    return torch.nn.functional.normalize(found, dim=-1).numpy()


@cache
@torch.no_grad()
def see_texts(texts: tuple[str, ...]) -> np.ndarray:
    # 사진마다 다시 계산하면 아주 느려서 문장은 처음 한 번만 계산한다
    model, processor = _load("match")
    sentences = [f"this is a photo of {text}." for text in texts]
    with _one_at_a_time:  # 문장을 나누는 도구는 여럿이 같이 쓰면 에러가 난다
        inputs = processor(text=sentences, padding="max_length", max_length=64, return_tensors="pt")

    def read(*values):
        found = model.get_text_features(**dict(zip(inputs, values)))
        return getattr(found, "pooler_output", found)

    return _unit(run(read, *inputs.values()))


@once
@torch.no_grad()
def see_image(image: Image.Image) -> np.ndarray:
    """설명과 견줄 수 있게 바꾼 사진. match_texts에 넣는다."""
    model, processor = _load("match")

    def look(pixels):
        found = model.get_image_features(pixel_values=pixels)
        return getattr(found, "pooler_output", found)

    return _unit(run(look, processor(images=image, return_tensors="pt")["pixel_values"]))[0]


def match_texts(view: np.ndarray, groups: Mapping[str, Sequence[str]]) -> dict[str, float]:
    """사진이 각 설명 묶음과 얼마나 맞는지. 숫자끼리의 차이만 뜻이 있다."""
    scale = _load("match")[0].logit_scale.exp().item()
    return {
        name: float((see_texts(tuple(texts)) @ view).mean() * scale)
        for name, texts in groups.items()
    }
