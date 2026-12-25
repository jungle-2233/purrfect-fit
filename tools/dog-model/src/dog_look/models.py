"""사진을 읽는 모델 4개. 처음 한 번만 불러오고 계속 다시 쓴다.

모두 Apache-2.0이고 유료 API는 쓰지 않는다.
"""

from dataclasses import dataclass
from functools import cache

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

# 모델이 바뀌어 결과가 달라지지 않게 버전을 고정한다
DETECT = ("PekingU/rtdetr_r50vd", "df939e661d8c52e80608d1ec566561aabd25a4e7")
SEGMENT = ("facebook/sam2.1-hiera-small", "ee5bba1d82bb8749febdf90f45e84b687142ba03")
POSE = ("usyd-community/vitpose-plus-base", "92be54d7a29e42fad47b6e2ca01dd9e685a61e0d")
MATCH = ("google/siglip2-base-patch16-224", "75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2")

# 털 많은 강아지를 다른 동물로 보는 경우가 있다
ANIMALS = {"dog", "cat", "sheep", "teddy bear", "horse", "cow", "bear"}
# 또렷한 강아지 사진은 대개 0.85를 넘었고, 아무것도 없는 잡음 그림도 0.53까지 나왔다
FOUND = 0.6
ANIMAL_POSE = 3  # ViTPose++에서 동물 관절을 찾는 번호

# 관절 번호
NOSE, EYES, EARS, SHOULDERS, PAWS, HIPS = 0, (1, 2), (3, 4), (5, 6), (9, 10), (11, 12)


@dataclass(frozen=True)
class Dog:
    """사진에서 찾은 강아지 한 마리"""

    image: Image.Image
    mask: np.ndarray  # 강아지인 자리가 True
    points: np.ndarray  # 관절 17개의 (x, y)
    scores: np.ndarray  # 관절마다 얼마나 확실한지 0~1


@cache
def _load(kind: str):
    model, processor, (name, revision) = {
        "detect": (RTDetrForObjectDetection, AutoProcessor, DETECT),
        "segment": (Sam2Model, Sam2Processor, SEGMENT),
        "pose": (VitPoseForPoseEstimation, AutoProcessor, POSE),
        "match": (AutoModel, AutoProcessor, MATCH),
    }[kind]
    return (
        model.from_pretrained(name, revision=revision).eval(),
        processor.from_pretrained(name, revision=revision),
    )


def load_models() -> None:
    """모델을 미리 불러온다. 서버가 켜질 때 부르면 첫 요청이 느리지 않다."""
    for kind in ("detect", "segment", "pose", "match"):
        _load(kind)


@torch.no_grad()
def find_dog(image: Image.Image) -> Dog | None:
    """가장 크게 나온 강아지 한 마리를 찾아 오려내고 관절을 찾는다. 없으면 None"""
    model, processor = _load("detect")
    result = processor.post_process_object_detection(
        model(**processor(images=image, return_tensors="pt")),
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

    model, processor = _load("segment")
    inputs = processor(images=image, input_boxes=[[box]], return_tensors="pt")
    masks = processor.post_process_masks(
        model(**inputs, multimask_output=False).pred_masks, inputs["original_sizes"]
    )
    pieces, count = label(masks[0][0, 0].numpy() > 0)
    if not count:
        return None
    mask = pieces == np.bincount(pieces.ravel())[1:].argmax() + 1  # 가장 큰 덩어리만

    model, processor = _load("pose")
    boxes = [np.array([[box[0], box[1], box[2] - box[0], box[3] - box[1]]])]
    inputs = processor(image, boxes=boxes, return_tensors="pt")
    pose = processor.post_process_pose_estimation(
        model(**inputs, dataset_index=torch.tensor([ANIMAL_POSE])), boxes=boxes, threshold=0
    )[0][0]
    return Dog(image, mask, pose["keypoints"].numpy().copy(), pose["scores"].numpy())


@torch.no_grad()
def match_texts(image: Image.Image, groups: dict[str, list[str]]) -> dict[str, float]:
    """사진이 각 설명 묶음과 얼마나 맞는지. 숫자끼리의 차이만 뜻이 있다."""
    model, processor = _load("match")
    texts = [f"this is a photo of {text}." for group in groups.values() for text in group]
    inputs = processor(
        text=texts, images=image, padding="max_length", max_length=64, return_tensors="pt"
    )
    logits = iter(model(**inputs).logits_per_image[0].tolist())
    return {name: sum(next(logits) for _ in group) / len(group) for name, group in groups.items()}
