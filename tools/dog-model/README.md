# 움직이는 강아지 모형과 사진 읽기

처음 만든 흰 곱슬 강아지 파일(`dog.bin`, `dog-more.bin`)을 만드는 코드다. 사이트 빌드에는 들어가지 않는다.
지금 `/pet-agent`에 나오는 강아지는 품종별로 새로 만든 `dog.bin`이고, 이 코드로 만든 파일이 아니다. 화면은 `dog.bin`만 받고, 나머지 털은 `animated/grow.js`가 심는다.
강아지 사진에서 그 모형에 넣을 특징 값을 읽는 코드(`dog_look`)도 여기 있다.
몸은 블렌더로 직접 만들었고, 외부 모델이나 유료 에셋은 쓰지 않았다.

## 파일

| 위치 | 하는 일 |
| --- | --- |
| `src/build.py` | 몸에 털 42만 올을 심고 그늘을 계산해 웹용 파일로 저장한다 |
| `src/split.py` | 이미 만든 파일에서 먼저 받을 털 수를 바꾼다 |
| `src/fur.py` | 털 심기. 부위별 길이, 곱슬 정도, 색 |
| `src/rig.py` | 뼈대. `J`가 관절 위치의 원본이다 |
| `src/shape.py` | 몸의 모양(거리 함수) |
| `src/dog_look/` | 강아지 사진에서 특징 값(`DogLook`)을 읽는다. 바깥에서 부르는 함수는 `read_look` 하나다 |
| `requirements.txt` | `dog_look`에 필요한 패키지와 정확한 버전 |
| `src/white-curly-dog.body.glb` | 블렌더로 만든 털 없는 몸 |
| `frontend/public/dogs/curly-white/` | 만들어진 파일이 놓이는 곳 |
| `frontend/src/components/dog-3d/animated/` | 화면에 그리고 움직이는 코드 |

## 강아지 파일 다시 만들기 (약 1분)

`tools/dog-model` 폴더에서 실행한다. `frontend/public/dogs/curly-white/`의 두 파일을 덮어쓴다.

```bash
pip install numpy scipy
python src/build.py 0.385 ../../frontend/public/dogs/curly-white 70000 420000
```

숫자는 차례로 털 빽빽함, 먼저 받을 털 수, 전체 털 수다.
먼저 받을 털 수는 화면이 휴대폰에서 쓰는 단계(`animated/dog.js`의 `LEVELS`)와 맞춘다. 이미 만든 파일은 `python src/split.py 강아지폴더 70000`으로 바꿀 수 있다.

`.bin`은 gzip이다. 풀면 앞 4바이트가 머리말 길이, 그다음이 JSON(관절표 `bones`, 배열 위치 `arrays`), 그다음이 숫자들이다.

## 강아지 사진에서 특징 값 읽기

방향별 사진(정면, 오른쪽, 왼쪽, 뒤, 배)을 넣으면 `DogLook`이 나온다. 일부만 넣어도 된다.
형식은 `frontend/src/components/dog-3d/dogLook.ts`에 있고, 화면에서는 `AnimatedDogViewer`의 `look`에 넣는다.

### 설치 (Python 3.14)

`tools/dog-model` 폴더에서 실행한다. 패키지가 약 0.9GB, 모델이 약 2.3GB다.
모델은 처음 실행할 때 `~/.cache/huggingface`에 한 번만 받는다. 다른 곳에 두려면 환경 변수 `HF_HOME`을 바꾼다.

```bash
uv venv --python 3.14
uv pip install -r requirements.txt
uv pip install --no-deps -e .
```

패키지를 바꿀 때는 `pyproject.toml`을 고치고 목록을 다시 만든다.

```bash
uv pip compile pyproject.toml -o requirements.txt --universal --python-version 3.14 --index https://download.pytorch.org/whl/cpu --emit-index-url
```

### 명령어로 쓰기

```bash
uv run --no-project python -m dog_look --front 정면.jpg --right 오른쪽.jpg --left 왼쪽.jpg --back 뒤.jpg --belly 배.jpg -o look.json
```

### 파이썬에서 부르기

```python
from dog_look import load_models, read_look

load_models()  # 서버가 켜질 때 한 번. 안 불러도 첫 사진에서 알아서 불러온다
result = read_look({"front": front_bytes, "right": right_bytes})
result["look"]     # DogLook. 못 읽은 값은 None
result["missing"]  # {"colors.belly": "배 사진이 없음", ...}
result["unused"]   # {"back": "강아지를 찾지 못함", ...}
```

- 파일 저장, 화면, DB는 모른다. 사진은 파일 내용(`bytes`)이나 PIL 이미지로 넣는다.
- `right`는 강아지의 오른쪽 옆모습이다. 모르는 방향 이름을 넣으면 `ValueError`가 난다.
- CPU로 몇 초 넘게 걸리는 일반 함수다. FastAPI의 `async def`에서는 `await run_in_threadpool(read_look, photos)`로 부른다.
- 여러 요청이 와도 한 번에 하나씩 읽는다.
- 사진 5장에 16코어 노트북은 약 12초, 코어 2개만 쓰면 약 30초 걸렸다. 메모리는 최대 약 3.6GB다. (Windows, GPU 없이 잰 값)

### 테스트

색 읽기만 확인한다. AI 모델과 사진은 쓰지 않는다.

```bash
uv run --no-project python -m unittest discover tests
```

### 값마다 읽는 방법

| 값 | 방법 |
| --- | --- |
| `colors` | 강아지만 오려내고 눈·코·혀·그늘을 뺀 뒤 조명 색을 덜어 낸다. 부위 색이 온몸 색과 비슷하면 같은 색으로 둔다. 색 있는 털과 흰 털이 함께 있으면(시바견 등) 색 있는 털만 읽는다 |
| `colors.white` | 색 있는 털과 흰 털이 함께 있을 때 흰 털의 색감. 밝기는 조명 때문에 알 수 없어 정해진 값을 쓴다 |
| `whiteShare` | 두 색으로 나뉜 사진에서 검은 털을 뺀 털 가운데 흰 털의 비율(0~1). 정면은 가슴이 크게 보이므로 옆 사진이 있으면 옆 사진만 쓴다. 두 색이 아니면 비운다. 한 색 3D는 이 값이 0.5를 넘으면 온몸을 `colors.white`로 칠하고, 흰 털 색을 못 읽었으면 원래 색을 그대로 둔다 |
| `colors.belly` | 배 사진에서만 읽는다. 맨살이 비치는 곳은 빼고, 맨살이 많으면 비운다 |
| `ears.shape` | 늘어진 귀, 선 귀가 뚜렷할 때만 답한다. 접힌 귀는 자주 틀려서 비운다 |
| `curl` | 곱슬이 뚜렷하면 1. 얼마나 곱슬인지, 곧은 털인지는 구분하지 못한다 |
| `ratios` | 옆모습 윤곽에서 몸통 길이로 나눈 값. 3D의 몇 배인지는 화면이 `dog.bin`을 같은 방법으로 재서 정한다(`animated/proportions.js`). 머리와 주둥이는 얼굴이 옆을 보고 고개를 바로 든 사진이 있어야 한다. 말린 꼬리는 양쪽에서 비슷하게 나올 때만 쓴다 |
| `ears.length`, `furLength`, `colors.tail` | 믿을 만한 방법이 없어서 늘 비운다 |

### 쓰는 모델

모두 Apache-2.0이라 무료이고 상업적으로 쓸 수 있다. 내 컴퓨터에서 돌리며 사진을 밖으로 보내지 않는다. 버전은 `models.py`에 고정했다.

| 모델 | 하는 일 |
| --- | --- |
| [PekingU/rtdetr_r50vd](https://huggingface.co/PekingU/rtdetr_r50vd) | 강아지 찾기 |
| [facebook/sam2.1-hiera-small](https://huggingface.co/facebook/sam2.1-hiera-small) | 오려내기 |
| [usyd-community/vitpose-plus-base](https://huggingface.co/usyd-community/vitpose-plus-base) | 관절 찾기 |
| [google/siglip2-base-patch16-224](https://huggingface.co/google/siglip2-base-patch16-224) | 귀 모양, 곱슬 여부 |

### 한계

- 3D에 넣어 눈으로 확인한 실제 강아지는 흰 곱슬 강아지 한 마리와 황색 시바견 세 마리뿐이다. 다른 강아지는 값이 틀릴 수 있다.
- 위에서 내려다본 사진은 다리가 실제보다 짧게 나온다.
- 색은 조명을 짐작해서 고친 값이라 실제 털과 조금 다르다. 흰 털은 실제보다 조금 어둡게 나온다.
- 한 색 3D는 얼룩무늬를 그대로 그리지 못하고 더 넓은 쪽 색 하나로 칠한다. 흰 털과 색 있는 털이 반반에 가까우면 사진에 따라 어느 쪽이든 될 수 있다.
- 흰 강아지도 조명 때문에 일부가 누렇게 찍히면 갈색 털이 있는 것으로 볼 수 있다.
- 옷을 입은 사진은 옷 색을 털 색으로 읽을 수 있다. 귀가 가려져 있어도 귀 모양을 답할 수 있다.
- 고양이 같은 다른 동물도 강아지로 볼 수 있다.
- 사진 원본은 공개 레포에 커밋하지 않는다.

## 화면에서 쓰는 법

React에서는 `AnimatedDogViewer`를 쓴다. 그 안에서 아래 함수를 부른다.

- `dog.motion.play('lick' | 'walk' | null)`: 바닥 핥기 8초, 걷기 10초. 시간은 `motion.js`의 `TIMES`
- `dog.setFit({ neckCm, chestCm, backCm, weightKg }, { legs, head, muzzle, tail })`: 모르는 값은 null
  - 돌려주는 값: `measured`(바꾼 몸을 잰 cm), `guessed`(입력이 없어 짐작한 것), `off`(모양 한계 때문에 못 맞춘 것)
  - 두 번째 값은 배율이다. 모르면 뺀다. 사진에서 잰 비율은 `toRatios`로 바꿔 넣는다(`setLook`이 해 준다)
- 재는 자리: 목 = 목 가운데보다 조금 위, 가슴 = 앞다리 바로 뒤, 등 = 목이 시작하는 곳부터 꼬리가 시작하는 곳. 모두 털 없는 몸 기준

## 알아둘 점

- 보여주기용이다. 옷 사이즈 판정에는 쓰지 않는다.
- 숨쉬기 폭, 걸음, 꼬리 각도는 실제 강아지를 재서 넣은 값이 아니라 눈으로 맞춘 값이다.
- 기본 몸무게 6.3kg은 모형 부피로 짐작한 값이다. 몸무게는 배와 허리 굵기에 ±10%까지만 반영한다.
