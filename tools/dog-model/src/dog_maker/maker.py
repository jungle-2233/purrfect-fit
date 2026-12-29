"""강아지 사진 → 그 강아지의 3D(dog.bin). 바깥에서 부르는 함수는 make_dog 하나다."""

import contextlib
import hashlib
import logging
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, wait

from dog_look.models import at_work
from dog_look.reader import open_image

from . import anydog, shape
from .bake import light, plant
from .body import make_body
from .fit_face import fit, mix
from .memory import give_back
from .paint import look, paint
from .ratio import fix_ratios
from .read_photos import Job, read
from .refine import refine
from .stopping import check, stop_when

log = logging.getLogger(__name__)


class NoDog(Exception):
    """사진에서 강아지를 찾지 못함"""


class _WeightChanged(Exception):
    """만드는 도중에 몸무게가 들어와 품종을 섞는 비율이 달라짐"""


_jobs: OrderedDict[bytes, Job] = OrderedDict()  # 최근에 읽은 강아지들. 메모리에만 둔다
KEEP_JOBS = 3


def _read(photos) -> Job:
    """사진을 읽는다. 최근에 읽은 사진이면 그 답을 쓴다. 몸무게를 넣기 전에 만들기 시작하고, 넣은 뒤에 같은 사진이 다시 온다"""
    images = {name: open_image(photo) for name, photo in photos.items()}
    text = repr([(name, image.size) for name, image in images.items()]).encode()
    key = hashlib.sha256(text + b"".join(image.tobytes() for image in images.values())).digest()
    job = _jobs.pop(key, None) or read(images)
    if job is None:
        raise NoDog
    for other in list(_jobs.values())[:-1]:  # 만들다 만 것은 크니 바로 앞의 하나만 둔다
        other.begun.clear()
    _jobs[key] = job
    while len(_jobs) > KEEP_JOBS:
        _jobs.popitem(last=False)
    return job


def _same_mix(breeds, a, b) -> bool:
    """몸무게가 a일 때와 b일 때 품종을 섞는 비율이 같은지. 6%보다 작은 차이는 눈에 안 보인다"""
    a, b = (dict(zip(*mix(breeds, kg), strict=True)) for kg in (a, b))
    return all(abs(a.get(name, 0) - b.get(name, 0)) < 0.06 for name in a | b)


def make_dog(photos, on_step=lambda step: None, weight_of=lambda: None) -> bytes:
    """photos: {"front": 사진(바이트나 PIL), ...}. 방향은 일부만 있어도 된다.
    weight_of: 몸무게(kg)나 None을 주는 함수. 만드는 도중에 몸무게가 들어와도 된다."""
    began = time.time()

    def tell(step):
        give_back()
        log.info("%s %.0f초", step, time.time() - began)
        on_step(step)

    tell("read")
    job = _read(photos)
    while True:
        # 몸무게는 품종을 섞는 비율에만 쓴다. 비율이 같으면 3D도 같아서 다시 만들지 않는다
        kg = job.weight_kg = weight_of()
        for made_kg, data in job.made.items():
            if _same_mix(job.read["breeds"], made_kg, kg):
                tell("done")
                return data

        if not _same_mix(job.read["breeds"], job.begun_kg, kg):
            job.begun.clear()
        job.begun_kg = kg

        def is_other_mix(kg=kg):
            now = weight_of()
            return now != kg and not _same_mix(job.read["breeds"], kg, now)

        def step(name):
            check()
            tell(name)

        with contextlib.suppress(_WeightChanged):
            with stop_when(is_other_mix, _WeightChanged), at_work():
                job.made[kg] = _make(job, step)


@contextlib.contextmanager
def _aside(work, *args):
    """work를 옆에서 시작한다. 이 안의 일이 도중에 멈추면 그만하라고 알리기만 하고, 끝나기를 기다리지 않는다"""
    is_over = threading.Event()
    pool = ThreadPoolExecutor(1)
    try:
        yield pool.submit(work, *args, is_over)
    finally:
        is_over.set()
        pool.shutdown(wait=False)


def _make(job, step) -> bytes:
    """단계마다 답을 job.begun에 남긴다. 도중에 멈췄다가(stopping) 다시 부르면 끝낸 단계 다음부터 한다"""
    begun = job.begun
    if "face" not in begun:
        step("face")
        shaped, cams = fit(job)
        refine(job, shaped, cams)
        begun["face"] = shaped, cams
    shaped, cams = begun["face"]
    dog = anydog.Any().load(shaped)
    shape.use(dog)
    step("body")
    # 사진만 있으면 되는 일(look)과 빛 계산은 옆에서 같이 한다
    with ThreadPoolExecutor(1) as beside, _aside(look, job, cams, dog) as seen:
        if "body" not in begun:
            begun["body"] = make_body(dog)
        if "fur" not in begun:
            step("fur")
            begun["fur"] = plant(dog, begun["body"])
        file, fur = begun["fur"]

        def add_light():
            wait([seen])  # 색칠이 기다리는 look이 먼저다
            if "lit" not in begun:
                begun["lit"] = fix_ratios(job, shaped, light(dog, begun["body"], file, fur))
            return begun["lit"]

        lit = beside.submit(add_light)
        step("color")
        data = paint(job, shaped, cams, dog, file.copy(), fur, seen.result(), lit.result)
    begun.clear()
    return data
