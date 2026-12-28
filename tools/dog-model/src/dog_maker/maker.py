"""강아지 사진 → 그 강아지의 3D(dog.bin). 바깥에서 부르는 함수는 make_dog 하나다."""

import io
import logging
import time
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageOps

from . import anydog, shape
from .bake import bake
from .body import make_body
from .fit_face import fit
from .memory import give_back
from .paint import cut, look, paint
from .ratio import fix_ratios
from .read_photos import read
from .refine import refine

log = logging.getLogger(__name__)


class NoDog(Exception):
    """사진에서 강아지를 찾지 못함"""


def _open(photo) -> Image.Image:
    image = Image.open(io.BytesIO(photo)) if isinstance(photo, bytes) else photo
    return ImageOps.exif_transpose(image).convert("RGB")


def make_dog(photos, on_step=lambda step: None, weight_kg=None) -> bytes:
    """photos: {"front": 사진(바이트나 PIL), ...}. 방향은 일부만 있어도 된다."""
    began = time.time()

    def step(name):
        give_back()
        log.info("%s %.0f초", name, time.time() - began)
        on_step(name)

    step("read")
    job = read({name: _open(photo) for name, photo in photos.items()})
    if job is None:
        raise NoDog
    job.weight_kg = weight_kg
    with ThreadPoolExecutor(1) as beside:  # 사진만 있으면 되는 일은 옆에서 같이 한다
        step("face")
        photos = beside.submit(cut, job)
        shaped, cams = fit(job)
        refine(job, shaped, cams)
        step("body")
        dog = anydog.Any().load(shaped)
        shape.use(dog)
        seen = beside.submit(lambda: look(job, cams, dog, photos.result()))
        body = make_body(dog)
        step("fur")
        data = fix_ratios(job, shaped, bake(dog, body))
        step("color")
        data = paint(job, shaped, cams, dog, data, seen.result())
    step("done")
    return data
