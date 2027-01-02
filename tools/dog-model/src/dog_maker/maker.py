"""강아지 사진 → 그 강아지의 3D(dog.bin). 바깥에서 부르는 함수는 make_dog 하나다."""

import contextlib
import functools
import logging
import time
from collections import OrderedDict

from dog_look.models import at_work, name_of
from dog_look.reader import open_image

from . import anydog, shape, to_photo
from .bake import grow, light, plant
from .body import color_skin, make_body
from .fit_face import fit, same_look
from .later import Aside
from .look import look, look_ahead, match_cells
from .memory import give_back
from .paint import paint
from .ratio import fix_ratios
from .read_photos import Job, read
from .refine import refine
from .stopping import check, stop_when

log = logging.getLogger(__name__)


class NoDog(Exception):
    """사진에서 강아지를 찾지 못함"""


class _WeightChanged(Exception):
    """만드는 도중에 몸무게가 들어와 모습이 달라짐"""


_jobs: OrderedDict[str, Job] = OrderedDict()  # 최근에 읽은 강아지들. 메모리에만 둔다
KEEP_JOBS = 3


def _read(photos) -> Job:
    """사진을 읽는다. 최근에 읽은 사진이면 그 답을 쓴다. 몸무게를 넣기 전에 만들기 시작하고, 넣은 뒤에 같은 사진이 다시 온다"""

    def load(photo):
        image = open_image(photo)
        name_of(image)
        return image

    images = dict(zip(photos, shape.each(load, photos.values())))
    key = repr([(name, name_of(image)) for name, image in images.items()])
    job = _jobs.pop(key, None) or read(images)
    if job is None:
        raise NoDog
    for other in list(_jobs.values())[:-1]:  # 만들다 만 것은 크니 바로 앞의 하나만 둔다
        other.begun, other.ahead = {}, None
    _jobs[key] = job
    while len(_jobs) > KEEP_JOBS:
        _jobs.popitem(last=False)
    return job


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
    is_same = functools.cache(functools.partial(same_look, job))
    while True:
        # 몸무게는 품종을 섞는 비율에만 쓴다. 그래도 모습이 같으면 다시 만들지 않는다
        kg = job.weight_kg = weight_of()
        for made_kg, data in job.made.items():
            if is_same(made_kg, kg):
                tell("done")
                return data

        if not is_same(job.begun_kg, kg):
            job.begun = {}  # 비우지 않고 새로 둔다. 옆에서 하던 일이 뒤늦게 답을 남길 수 있다
        job.begun_kg = kg

        def is_other_mix(kg=kg):
            now = weight_of()
            return now != kg and not is_same(kg, now)

        def step(name):
            check()
            tell(name)

        with contextlib.suppress(_WeightChanged):
            with stop_when(is_other_mix, _WeightChanged), at_work():
                job.made[kg] = _make(job, step)


def _make(job, step) -> bytes:
    """단계마다 답을 job.begun에 남긴다. 도중에 멈췄다가(stopping) 다시 부르면 끝낸 단계 다음부터 한다.
    코어 하나로만 도는 계산이 많아, 서로 기다리지 않는 일은 옆에서 같이 한다"""
    begun = job.begun
    if job.ahead is None:
        job.ahead = look_ahead(job)
    if "face" not in begun:
        step("face")
        shaped, cams = fit(job)
        refine(job, shaped, cams)
        begun["face"] = shaped, cams
    shaped, cams = begun["face"]
    dog = anydog.Any().load(shaped)
    shape.use(dog)
    step("body")
    with Aside() as aside:
        seen = aside(look, job, cams, dog)
        if "bare" not in begun:
            begun["bare"] = make_body(dog)
        if "fur" not in begun:
            step("fur")
            hair = aside(grow, begun["bare"])  # 오래 걸려서, 살에 색을 넣는 동안 옆에서 한다
            begun["body"] = color_skin(dog, begun["bare"])
            begun["fur"] = plant(dog, begun["body"], lambda: to_photo.fit(job, cams, dog, hair()))
        file, fur = begun["fur"]

        def add_light():
            if "lit" not in begun:
                begun["lit"] = light(dog, begun["body"], file, fur)
            return begun["lit"]

        def ratios(lit):
            return fix_ratios(job, shaped, lit.copy()).h["breed"]["ratios"]

        step("color")
        match = functools.partial(match_cells, job, cams, dog, seen())
        data = paint(
            job, shaped, cams, dog, file.copy(), fur, seen(), match, add_light, ratios, aside
        )
    begun.clear()
    job.ahead = None
    return data
