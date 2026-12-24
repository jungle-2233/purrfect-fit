# 움직이는 강아지 모형 만들기

`/pet-agent` 화면의 3D 강아지 파일(`dog.bin`, `dog-more.bin`)을 만드는 코드다. 사이트 빌드에는 들어가지 않는다.
몸은 블렌더로 직접 만들었고, 외부 모델이나 유료 에셋은 쓰지 않았다.

## 파일

| 위치 | 하는 일 |
| --- | --- |
| `src/build.py` | 몸에 털 42만 올을 심고 그늘을 계산해 웹용 파일로 저장한다 |
| `src/fur.py` | 털 심기. 부위별 길이, 곱슬 정도, 색 |
| `src/rig.py` | 뼈대. `J`가 관절 위치의 원본이다 |
| `src/shape.py` | 몸의 모양(거리 함수) |
| `src/photo_ratio.py` | 옆모습 사진에서 다리·꼬리·머리·주둥이 비율을 잰다 |
| `src/white-curly-dog.body.glb` | 블렌더로 만든 털 없는 몸 |
| `frontend/public/dogs/curly-white/` | 만들어진 파일이 놓이는 곳 |
| `frontend/src/components/dog-3d/animated/` | 화면에 그리고 움직이는 코드 |

## 강아지 파일 다시 만들기 (약 1분)

`tools/dog-model` 폴더에서 실행한다. `frontend/public/dogs/curly-white/`의 두 파일을 덮어쓴다.

```bash
pip install numpy scipy
python src/build.py 0.385 ../../frontend/public/dogs/curly-white 250000 420000
```

숫자는 차례로 털 빽빽함, 먼저 받을 털 수, 전체 털 수다.

`.bin`은 gzip이다. 풀면 앞 4바이트가 머리말 길이, 그다음이 JSON(관절표 `bones`, 배열 위치 `arrays`), 그다음이 숫자들이다.

## 화면에서 쓰는 법

React에서는 `AnimatedDogViewer`를 쓴다. 그 안에서 아래 함수를 부른다.

- `dog.motion.play('lick' | 'walk' | null)`: 바닥 핥기 8초, 걷기 10초. 시간은 `motion.js`의 `TIMES`
- `dog.setFit({ neckCm, chestCm, backCm, weightKg }, { legs, head, muzzle, tail })`: 모르는 값은 null
  - 돌려주는 값: `measured`(바꾼 몸을 잰 cm), `guessed`(입력이 없어 짐작한 것), `off`(모양 한계 때문에 못 맞춘 것)
  - 두 번째 값은 사진 비율이다. 기본 모형의 몇 배인지를 뜻하고, 모르면 뺀다
- 재는 자리: 목 = 목 가운데보다 조금 위, 가슴 = 앞다리 바로 뒤, 등 = 목이 시작하는 곳부터 꼬리가 시작하는 곳. 모두 털 없는 몸 기준

## 알아둘 점

- 보여주기용이다. 옷 사이즈 판정에는 쓰지 않는다.
- 숨쉬기 폭, 걸음, 꼬리 각도는 실제 강아지를 재서 넣은 값이 아니라 눈으로 맞춘 값이다.
- 기본 몸무게 6.3kg은 모형 부피로 짐작한 값이다. 몸무게는 배와 허리 굵기에 ±10%까지만 반영한다.
