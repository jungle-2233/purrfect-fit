# 움직이는 강아지 모형과 사진 읽기, 사진으로 3D 만들기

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
| `src/dog_look/pick.py` | 사진과 가장 비슷한 3D 묶음과 털 길이를 고른다 |
| `src/dog_look/server.py` | 화면이 부르는 사진 읽는 서버 |
| `src/dog_maker/` | 강아지 사진으로 그 강아지만의 `dog.bin`을 만든다 |
| `src/dog_maker/gpu_server.py` | GPU가 있는 서버에 만들기를 맡기고, 꺼지면 이 서버가 이어받는다 |
| `src/dog_maker/helper.py` | 다른 프로세스에서 만든다. 여러 마리를 함께 만들 때 쓴다 |
| `src/dog_look/gpu.py` | AI를 GPU와 CPU 가운데 어디서 돌릴지 정한다 |
| `gpu/` | GPU 서버의 이미지와 켜는 방법, 시간과 모습을 재는 `measure.py` |
| `src/dog_maker/store.py` | 다 만든 `dog.bin`을 S3의 `dogs/`에 두고 거기서 가져온다 |
| `requirements.txt` | `dog_look`과 `dog_maker`에 필요한 패키지와 정확한 버전 |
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
형식은 `frontend/src/entities/pet/dogLook.ts`에 있고, 화면에서는 `AnimatedDogViewer`의 `look`에 넣는다.

### 설치 (Python 3.14)

`tools/dog-model` 폴더에서 실행한다. 패키지가 약 1.1GB, 모델이 약 2.3GB다.
모델은 처음 실행할 때 `~/.cache/huggingface`에 한 번만 받는다. 다른 곳에 두려면 환경 변수 `HF_HOME`을 바꾼다.

```bash
uv venv --python 3.14
uv pip install --index-strategy unsafe-best-match -r requirements.txt
uv pip install --no-deps -e .
```

패키지를 바꿀 때는 `pyproject.toml`을 고치고 목록을 다시 만든다.

```bash
uv pip compile pyproject.toml -o requirements.txt --universal --python-version 3.14 --index https://download.pytorch.org/whl/cpu --emit-index-url --index-strategy unsafe-best-match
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
result["kind"]     # 가장 비슷한 3D 묶음. "shiba" 등 8개. 강아지를 못 찾으면 None
result["coat"]     # 털 길이. "short", "medium", "long"
result["isSimilar"]  # 정확한 견종이 아니라 비슷한 3D이면 True
result["failure"]  # 못 고른 이유. "bad_photo", "no_dog", "belly_only". 골랐으면 None
result["missing"]  # {"colors.belly": "배 사진이 없음", ...}
result["unused"]   # {"back": "강아지를 찾지 못함", ...}
```

- 파일 저장, 화면, DB는 모른다. 사진은 파일 내용(`bytes`)이나 PIL 이미지로 넣는다.
- `right`는 강아지의 오른쪽 옆모습이다. 모르는 방향 이름을 넣으면 `ValueError`가 난다.
- CPU로 몇 초 넘게 걸리는 일반 함수다. FastAPI의 `async def`에서는 `await run_in_threadpool(read_look, photos)`로 부른다.
- 여러 요청이 와도 한 번에 하나씩 읽는다.
- 사진 5장에 16코어 노트북은 약 12초, 코어 2개만 쓰면 약 30초 걸렸다. 메모리는 최대 약 3.6GB다. (Windows, GPU 없이 잰 값)

### 사진 읽는 서버

화면(온보딩, 프로필, `/pet-agent`)이 부르는 서버다. 켜져 있지 않으면 화면은 "내 강아지를 만들지 못했어요"와 다시 시도 버튼을 보여 준다.
아래 3D 만드는 서버(8200)도 `/look`에 똑같이 답한다. 그 서버를 켰으면 이 서버는 켜지 않고 `DOG_LOOK_URL`을 `http://127.0.0.1:8200`으로 바꾸는 편이 낫다. 같은 사진을 한 번만 읽어 더 빠르고, 메모리도 덜 쓴다. 배포된 사이트는 그렇게 돌아간다.
`tools/dog-model` 폴더에서 켠다. `http://127.0.0.1:8100`에 뜨고, 모델을 불러오는 데 약 13초 걸린다. 끌 때는 Ctrl+C.

```bash
uv run --no-project python -m dog_look.server
```

화면은 `/api/dog-look`으로 부르고, Next.js가 이 서버의 `/look`으로 넘긴다. 주소를 바꾸려면 `frontend/.env.local`의 `DOG_LOOK_URL`을 고친다.

| 주소 | 하는 일 |
| --- | --- |
| `POST /look` | `{"images": [{"angle": "front", "imageUrl": "data:image/jpeg;base64,..."}]}`를 받아 `look`, `kind`, `coat`, `isSimilar`를 준다 |
| `GET /health` | 켜져 있는지 확인한다 |

- 실패하면 `{"failureReason": "..."}`를 준다. `bad_photo`(못 여는 사진), `no_dog`(강아지 없음), `belly_only`(배 사진뿐), `bad_request`(형식 오류), `too_large`(20MB 초과), `error`(그 밖).
- 사진은 1~5장, JPEG·PNG·WEBP만 받는다. 저장하지 않고 로그에도 남기지 않는다.
- 내 컴퓨터에서만 열린다. 로그인 확인이 없으므로 그대로 인터넷에 열지 않는다.
- 여러 요청이 오면 한 번에 하나씩 읽는다. 앞 사람을 기다리다 2분이 넘으면 화면은 실패로 본다.

### 3D와 털 길이를 고르는 방법

- 사진마다 SigLIP2로 견종 설명 문장과 얼마나 맞는지 재고, 가장 맞는 묶음을 고른다. 배 사진은 쓰지 않는다.
- 3D가 없는 견종은 비슷한 묶음으로 보내고 `isSimilar`를 켠다. (예: 웰시코기 → 시바견, 요크셔테리어 → 말티즈)
- 묶음과 털 길이마다 어떤 3D를 어떤 털 배율로 쓸지는 `frontend/src/entities/pet/coatModels.ts` 표 한 곳에 있다.

### 테스트

색 읽기와 3D 모양 식, 만드는 서버의 순서, S3에 두는 순서를 확인한다. AI 모델, 사진, 진짜 S3는 쓰지 않는다.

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
| [google/siglip2-base-patch16-224](https://huggingface.co/google/siglip2-base-patch16-224) | 귀 모양, 곱슬 여부, 비슷한 3D, 털 길이 |

### 한계

- 3D에 넣어 눈으로 확인한 실제 강아지는 흰 곱슬 강아지 한 마리와 황색 시바견 세 마리뿐이다. 다른 강아지는 값이 틀릴 수 있다.
- 위에서 내려다본 사진은 다리가 실제보다 짧게 나온다.
- 색은 조명을 짐작해서 고친 값이라 실제 털과 조금 다르다. 흰 털은 실제보다 조금 어둡게 나온다.
- 한 색 3D는 얼룩무늬를 그대로 그리지 못하고 더 넓은 쪽 색 하나로 칠한다. 흰 털과 색 있는 털이 반반에 가까우면 사진에 따라 어느 쪽이든 될 수 있다.
- 흰 강아지도 조명 때문에 일부가 누렇게 찍히면 갈색 털이 있는 것으로 볼 수 있다.
- 옷을 입은 사진은 옷 색을 털 색으로 읽을 수 있다. 귀가 가려져 있어도 귀 모양을 답할 수 있다.
- 견종 고르기는 시험 사진 29장으로만 확인했다. 털 길이를 가르는 기준은 견종마다 같은 사진 1~4마리를 보고 정한 값이라 새 사진에서는 더 틀릴 수 있다. 닥스훈트 한 마리는 긴 털로 잘못 골랐다. 털 길이는 화면에서 바꿀 수 있다.
- 고양이 사진은 "강아지 없음"으로 답하지만 한 장으로만 확인했다. 다른 동물은 강아지로 볼 수 있다.
- 읽은 색은 3D 6개에만 넣는다. 무늬가 뭉개지는 나머지 7개는 원래 색 그대로 보여 준다(`frontend/src/features/pet-agent/my-dog/stageLook.ts`).
- 사진 원본은 공개 레포에 커밋하지 않는다.

## 사진으로 이 강아지만의 3D 만들기 (`dog_maker`)

품종 강아지 하나를 고르는 대신, 사진에 맞춘 `dog.bin`을 새로 만든다. 품종을 가리지 않는다.
뼈대와 몸 틀이 품종 강아지와 같아서 걷기, 핥기, 치수 맞추기, 옷 입히기를 그대로 쓴다.
설치는 위와 같다. 모델은 `facebook/dinov2-base`(약 350MB) 하나를 더 받는다.

### 만드는 서버

`tools/dog-model` 폴더에서 켠다. `http://127.0.0.1:8200`에 뜬다. 끌 때는 Ctrl+C.

```bash
uv run --no-project python -m dog_maker.server
```

코어를 2개만 쓰게 한 리눅스에서, 확인을 누른 때부터 재면 다음과 같다. (GPU 없음, 강아지마다 몇 초씩 다르다) 부탁을 받으면 번호를 먼저 주고 뒤에서 한 마리씩 만든다.
배포 서버(t3.xlarge)는 코어가 더 느려 이보다 1.5배쯤 걸린다. (비글 사진 3장을 같은 간격으로 넣어 견준 값)

- 사진 3장을 4초마다 고르고 5초 뒤에 확인: 약 15초
- 사진 3장을 한꺼번에 고르고 바로 확인: 약 26초
- 사진 5장을 4초마다 고르고 5초 뒤에 확인: 약 20초
- 세 명이 2초 간격으로 시작해 사진을 한 장씩 바꿔 가며 확인: 약 40초, 50초, 70초

켜면 AI를 미리 불러온다. 약 25초 걸리고, 그 사이에 온 부탁은 준비가 끝나는 대로 만든다.
메모리는 사진 3장에 최대 약 4.4GB, 5장에 약 4.8GB, 세 명이 함께 만들 때 약 4.9GB다. (리눅스에서 잰 값) 이 가운데 약 3GB는 읽어 둔 모델 파일이고, 메모리가 모자라면 컴퓨터가 알아서 비운다.
화면은 `/api/dog-maker`로 부르고, Next.js가 이 서버로 넘긴다. 주소는 `frontend/.env.local`의 `DOG_MAKER_URL`로 바꾼다.
만드는 동안 화면은 `/sticker`가 준 그림을 종이처럼 돌려 보여 준다.
켜져 있지 않거나 실패하면 화면은 `dog_look`이 고른 비슷한 강아지를 그대로 보여 준다.

| 주소 | 하는 일 |
| --- | --- |
| `POST /dogs` | `{"images": [{"angle": "front", "imageUrl": "data:image/jpeg;base64,..."}], "weightKg": 5.2}`를 받아 `{"id": "..."}`를 준다. 사진과 몸무게가 같으면 같은 번호다. 사진을 고르는 화면은 `draftId`(그 화면의 이름표)와 `isEarly`(아직 기다리는 사람이 없으면 `true`)도 보낸다 |
| `DELETE /drafts/{draftId}` | 화면에서 사진을 바꾸거나 지웠을 때 부른다. 그 화면의 사진으로 하던 일을 바로 멈춘다 |
| `POST /photos` | 사진 한 장(`{"angle": "front", "imageUrl": "data:..."}`)을 미리 읽어 둔다. 바로 202로 답하고 결과는 주지 않는다 |
| `POST /sticker` | 3D를 만드는 동안 보여 줄 그림. `/look`과 같은 형식으로 사진을 받아, 강아지만 오려 흰 테두리를 두른 투명 WebP를 준다. 정면에서 몸이 잘렸으면 다 나온 옆모습을 쓴다. 이미 읽은 사진이면 AI를 다시 돌리지 않는다 |
| `POST /look` | 비슷한 강아지를 고른다. 위의 사진 읽는 서버와 같다 |
| `GET /dogs/{id}` | `status`가 `waiting`, `working`, `done`, `failed`, `old` 가운데 하나. `old`는 만드는 방법을 고치기 전에 만든 파일만 있다는 뜻이다 |
| `GET /dogs/{id}/dog.bin` | 다 만든 파일 (약 5MB) |

- 화면은 사진을 고를 때마다 그 사진을 `/photos`로 보낸다. 다음 사진을 고르는 동안 읽어 두어서, 만들기 시작할 때는 읽는 시간이 거의 들지 않는다.
- 정면 사진이 있고 1.5초 동안 더 고르지 않으면 `isEarly`로 미리 만들기 시작한다. 확인을 누르면 기다리지 않고 바로 부탁하고, 미리 만들던 것이 있으면 이어서 만든다.
- 사진을 바꾸면 그 전 사진으로 만들던 것은 그 자리에서 멈춘다. 이미 읽은 사진은 다시 읽지 않는다. 한 화면에서는 마지막에 고른 사진의 강아지만 만든다.
- 확인을 누르고 기다리는 사람이 먼저다. 미리 만들던 것은 비켜 주었다가 하던 데부터 이어서 만들고, 미리 읽을 사진도 기다리는 사람이 없을 때 읽는다.
- 몸무게는 사진보다 나중에 적는다. 화면은 저장할 때까지 두지 않고, 적은 뒤 1초 동안 더 적지 않으면 그 몸무게와 함께 다시 부탁한다. 저장할 때도 한 번 더 부탁한다. 만드는 중이면 새로 시작하지 않고 이어서 만든다.
- 몸무게 때문에 모습이 달라질 때만 사진 읽기 다음부터 다시 한다. 품종을 섞는 비율이 거의 그대로이거나, 비율이 바뀌어도 부위 값이 품종끼리의 차이(표준편차)의 0.2배보다 적게 바뀌면 같은 모습으로 본다(`fit_face.py`의 `same_look`).
- 한 마리를 다 만들 때마다 단계별로 몇 초 걸렸는지 서버 로그에 한 줄 남긴다(`3D를 만듦: 사진 5장, 맡은 뒤 40초 (read 12.0, face 5.1, ...)`).
- 실패하면 `failureReason`이 `no_dog`(강아지 없음), `error`(그 밖)다. 기다리는 사람이 5명(함께 만드는 수마다 5명) 넘게 밀리면 `busy`로 받지 않는다.
- 사진은 메모리에서만 쓰고 디스크와 로그에 남기지 않는다. 다시 부탁할 때를 위해 마지막 세 마리의 사진만 메모리에 둔다. 다 만든 `dog.bin`만 임시 폴더에 둔다. 마지막으로 본 뒤 90일이 지나면 지우고, 그 뒤에 화면을 열면 다시 만든다. 폴더는 환경 변수 `DOG_MAKER_DIR`로 바꾼다.
- 환경 변수 `S3_BUCKET`과 `S3_REGION`이 있으면(배포 서버) 다 만든 파일을 S3의 `dogs/`에도 둔다. 내 컴퓨터에서는 비워 두면 된다.
- 환경 변수 `DOG_MAKERS`는 함께 만드는 강아지 수다. 비워 두면 1이고, 지금 서버와 내 컴퓨터가 그렇다. 2 이상이면 그만큼 프로세스를 나눠 한 마리씩 맡긴다. 프로세스마다 AI를 따로 불러와 메모리를 약 4~5GB씩 더 쓴다. 만드는 방법은 같아서 `dog.bin`도 똑같다.
- 환경 변수 `DOG_GPU_URL`이 있으면 그 주소의 GPU 서버가 켜져 있는 동안 만들기와 사진 읽기를 맡긴다. 내 컴퓨터에서는 비워 두면 된다. 켜는 방법은 `deploy/README.md`의 "3D 강아지를 GPU 서버에서 만들기"에 있다.
  - S3에 다 올라간 다음에 `done`으로 바꾼다. S3가 안 되거나 15초가 넘으면 기다리지 않고 폴더의 파일로 보여 주고, 10분마다 다시 보낸다. S3에 없는 파일은 90일이 지나도 폴더에서 지우지 않는다.
  - 폴더에 없는 강아지는 S3에서 받아 온다. 그래서 서버를 바꾸거나 둘로 늘려도 `VERSION`이 같으면 다시 만들지 않는다. 전 `VERSION`으로 만든 것도 S3에서 찾아 `old`로 보여 준다.
  - S3에 없는 파일은 404나 403으로 온다. 둘 다 없는 것으로 본다. 권한이 없는 것과 헷갈리지 않게, 서버를 켤 때 `dogs/check`를 써 보고 어느 권한이 없는지 로그에 `S3 확인:`으로 남긴다.
  - 강아지를 볼 때 하루에 한 번 S3의 저장 날짜를 새로 고친다. S3의 자동 삭제는 저장한 날부터 세기 때문이다. 지우는 규칙은 버킷에 넣는다(`deploy/README.md`).
- 만드는 방법을 고쳐 결과가 달라지면 `server.py`의 `VERSION`에 1을 더한다. 그래야 같은 사진도 새로 만든다. 새로 만드는 동안 화면은 전에 만든 파일을 보여 준다. `dog.bin`의 형식을 바꿔 옛 파일을 못 읽게 되면 `OLDEST`를 `VERSION`과 맞춘다.
- 내 컴퓨터에서만 열린다. 로그인 확인이 없으므로 그대로 인터넷에 열지 않는다.

### 만드는 차례

| 파일 | 하는 일 |
| --- | --- |
| `maker.py` | 아래를 차례로 부른다. 바깥에서 부르는 함수는 `make_dog` 하나다 |
| `read_photos.py` | 강아지를 오려내고 눈·코 자리, 품종, 귀 모양, 털 길이와 색을 읽는다. 모델은 `dog_look`의 것과 DINOv2를 쓴다 |
| `cutout.py` | 목줄을 뺀 강아지만 오려 내고, 작은 칸마다의 특징을 본다. 색을 칠할 때에야 쓴다 |
| `later.py` | 색을 칠할 때에야 쓰는 답(`cutout.py`)은 미뤄 두었다가, 사진을 다 읽은 뒤에 쉬는 코어에서 계산한다. 그래서 얼굴 맞추기를 먼저 시작한다. 만드는 동안에도 서로 기다리지 않는 계산(그늘, 가까운 털 찾기)은 옆의 스레드에서 같이 한다(`Aside`) |
| `table.py` | 품종 176개의 부위 값. 품종 특징을 아는 대로 적은 값이고, 얼굴 맞추기의 시작점이다 |
| `fit_face.py` | 사진 속 눈·코·윤곽에 얼굴과 귀 모양을 맞추고, 사진을 찍은 각도를 찾는다 |
| `refine.py` | 갈기, 볼 털, 수염, 눈과 코의 크기를 사진에서 잰다 |
| `shape.py`, `breeds.py`, `anydog.py`, `body.py` | 부위를 거리 함수로 섞어 한 덩어리의 몸을 만든다. 그래서 이음새가 없다 |
| `rig.py`, `ratio.py` | 뼈대를 넣고 몸 비율을 맞춘다 |
| `coat.py`, `bake.py` | 부위마다 길이와 방향이 다른 털 7만 올을 심는다. 화면이 42만 올까지 늘린다 |
| `known_dogs.py` | 미리 만들어 둔 3D 강아지 20마리의 특징과 견줘, 사진의 칸이 몸의 어느 자리인지 찾는다. 만들 때마다 3D를 다시 찍어 AI로 보지 않아도 된다 |
| `paint.py`, `white.py` | 얼굴은 찍은 각도 그대로 비추고, 몸은 `known_dogs.py`로 같은 부위를 찾아 색을 옮긴다. 그늘, 조명 색, 목줄은 뺀다 |
| `like_photo.py` | 칠이 끝난 색이 화면에서 어떻게 보일지 미리 계산해, 사진 속 같은 부위(11곳)의 색과 다른 만큼 고친다. 꼬리와 몸 털의 길이도 옆모습 사진에 맞춘다 |
| `same_place.py` | 얼굴과 귀의 자리마다, 칠한 색을 사진의 바로 그 자리 색과 다시 견줘 크게 다른 곳(지워진 검은 입술 등)을 고친다 |
| `stand.py` | 화면에 서 있는 자세(`animated/fit.js`)의 옆모습을 계산한다. `fit.js`의 `fitPos`를 고치면 같이 고친다 |
| `fast.py`, `ndimage.py`, `warm.py` | 오래 걸리는 계산을 numba로 다시 쓴 것. 아래 "빨리 계산하기"에 있다 |
| `stopping.py` | 사진이 바뀌거나, 몸무게가 들어와 모습이 달라지면 만들던 것을 도중에 멈춘다 |
| `data/` | 눈·코·목줄·털 길이를 읽고 부위를 찾는 데 쓰는 숫자. 사진은 들어 있지 않다. `known_dogs.npz`는 공개 자료의 강아지 사진(대부분 Tsinghua Dogs, CC BY 4.0)으로 만든 3D를 DINOv2로 본 특징이다 |

### 빨리 계산하기

오래 걸리는 계산은 numba로 한 번 더 써 두었다(`fast.py`, `ndimage.py`). 답은 numpy, scipy와 끝자리까지 같고, 한 마리에 3초쯤 덜 걸린다.

- numpy로 쓴 함수 위에 `@instead(빠른 것)`가 붙어 있으면 빠른 것이 대신 계산한다. 무엇을 계산하는지는 numpy 함수만 읽으면 된다.
- 그 numpy 함수를 고치면 빠른 것도 같이 고친다. 어려우면 `@instead`를 떼면 된다. 느려질 뿐 답은 맞다. 둘이 어긋나면 `tests/test_fast.py`가 실패한다.
- 처음 부를 때 기계어로 바꾸느라 모두 십 초쯤 걸린다. 첫 강아지가 기다리지 않게 서버를 켤 때 `warm.py`가 미리 부른다. 바꾼 것은 `src/dog_maker/__pycache__`(이미지에서는 `/numba`)에 남아 다음부터는 1초도 안 걸린다.
- 환경 변수 `DOG_FAST=0`이면 모두 numpy로 계산한다. 3D가 이상한데 여기가 의심되면 이렇게 켜서 견줘 본다.
- numba는 정해진 numpy 버전까지만 받는다(0.68은 2.6 아래). numpy를 올릴 때는 numba도 함께 올린다.

### 한계

- 사진에 안 찍힌 곳의 무늬는 짐작한다. 정면 사진 한 장이면 등과 옆은 실제와 다를 수 있다.
- 목이 아주 가는 품종은 `animated/fit.js`의 한계 때문에 목둘레가 입력값보다 최대 약 8cm 굵게 남는다.
- 눈으로 견준 강아지는 90마리(견종 50가지)다. 그 가운데 17마리는 고칠 때 한 번도 안 쓴 사진이다. 새 사진에서는 더 틀릴 수 있다.

### 고친 뒤 모든 강아지로 한 번에 확인하기

한 마리만 보고 고치면 다른 견종이 나빠진 것을 모른다. 만드는 방법을 고치면 가진 사진을 모두 다시 만들어 본다. 컴퓨터에 깔린 크롬이 있어야 한다.

```bash
uv run --no-project python check/report.py 사진폴더 결과폴더 --before 전에_만든_결과폴더
```

- 사진폴더에는 강아지마다 폴더를 두고 `front.jpg`, `left.jpg`, `right.jpg`, `back.jpg`, `belly.jpg` 가운데 있는 것을 넣는다. 치수를 알면 `size.json`(`{"neckCm": 38, "chestCm": 56, "backCm": 30, "weightKg": 11}`)도 넣는다. 사진은 레포 밖에 둔다.
- 사이트와 같은 화면 코드로 찍어, 사진과 3D를 같은 AI로 보고 부위마다의 색, 닮은 견종, 귀가 털에 묻혔는지를 견준다. `report.md`에 숫자와 나빠진 강아지가, `report.jpg`에 사진과 3D가 나란히 남는다.
- 한 마리에 1분쯤 걸린다. 숫자가 좋아도 이상해 보일 수 있으니 `report.jpg`를 꼭 눈으로 본다.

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

### GPU 서버

같은 `dog_maker.server`를 GPU가 있는 서버에서 하나 더 켠 것이다. AI만 GPU에서 돌고, 얼굴·몸·털·색을 만드는 계산은 거기서도 CPU가 한다.
화면은 늘 지금 서버하고만 말한다. 지금 서버가 `gpu_server.py`로 맡기고, 0.5초마다 물어보고, 다 되면 파일을 받아 둔다.

| 일어난 일 | 지금 서버가 하는 일 |
| --- | --- |
| GPU 서버가 꺼져 있음, AI를 불러오는 중, `VERSION`이 다름 | 맡기지 않고 직접 만든다 |
| 만드는 중에 꺼짐 | 잇따라 3번 답이 없으면 맡긴 강아지를 맡긴 차례대로 처음부터 만든다. 사진은 지금 서버의 메모리에도 있어 다시 받지 않는다 |
| GPU 서버가 S3에 못 올리고 꺼짐 | 다 만든 파일은 이미 받아 두었다. S3에는 지금 서버가 올린다 |
| 한 마리를 실패함 | 그 강아지만 직접 만든다. 잇따라 2마리면 5분 동안 맡기지 않는다 |
| 한 단계가 2분 넘게 그대로임 | 멈춘 것으로 보고 모두 직접 만든다. 5분 동안 맡기지 않는다 |
| 지금 서버가 만드는 중에 GPU 서버가 켜짐 | 만들던 것은 끝까지 직접 만들고, 다음 강아지부터 맡긴다 |

GPU용 패키지 목록(`gpu/requirements.txt`)은 PyPI에서만 받는다. PyPI의 리눅스용 torch가 GPU용이다. `requirements.txt`를 바꾸면 이것도 다시 만든다. 버전이 어긋나면 테스트가 실패한다.

```bash
grep '==' requirements.txt | sed 's/+cpu//' | uv pip compile pyproject.toml -c - -o gpu/requirements.txt --python-version 3.14 --python-platform x86_64-manylinux_2_28
```

GPU 서버는 3마리를 함께 만든다(`gpu/Dockerfile`의 `DOG_MAKERS`). 한 마리에 드는 시간은 대부분 코어 하나로 도는 계산이라, 한 마리씩 만들면 나머지 코어와 GPU가 논다. 몇 마리가 알맞은지는 `gpu/test.sh crowd`로 잰다.

CPU와 GPU는 곱셈을 하는 차례가 달라 숫자의 끝자리가 조금 다르다. 그래서 3D도 숫자까지 같지는 않다. 얼마나 다른지는 `gpu/measure.py`가 잰다. `gpu/`는 리눅스에서만 쓴다.
