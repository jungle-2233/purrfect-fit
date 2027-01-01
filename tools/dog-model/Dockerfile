FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /bin/
ENV UV_PYTHON_DOWNLOADS=0 UV_NO_CACHE=1 UV_SYSTEM_PYTHON=1
WORKDIR /app
COPY requirements.txt ./
RUN uv pip install --index-strategy unsafe-best-match -r requirements.txt
COPY pyproject.toml ./
COPY src/dog_look ./src/dog_look
COPY src/dog_maker ./src/dog_maker
RUN uv pip install --no-deps .
# numba로 쓴 계산을 미리 기계어로 바꿔 둔다. 안 그러면 새로 배포할 때마다 서버가 켜지는 데 십 초쯤 더 걸린다.
# 이미지를 만드는 기계와 돌리는 기계의 CPU가 달라도 쓰게, AVX2가 있는 x86 CPU면 모두 도는 것으로 만든다.
# 파일 시각이 바뀌면 다시 바꾸므로, 이미지에 담을 때 잘려 나가는 1초 아래를 미리 없앤다
ENV NUMBA_CACHE_DIR=/numba NUMBA_CPU_NAME=x86-64-v3 NUMBA_CPU_FEATURES=
RUN cd "$(python -c 'import dog_maker; print(dog_maker.__path__[0])')" && touch -d @0 fast.py ndimage.py seek.py mesh.py \
  && cd /app && python -m dog_maker.warm && chmod -R a+rwX /numba
# 모델(약 2.3GB)은 처음 켤 때 받아 볼륨에 둔다. 배포할 때마다 다시 받지 않는다
ENV HF_HOME=/models
RUN useradd --create-home app && install -d -o app /models /dogs
USER app
# 사진을 읽고 3D를 만드는 서버. 화면이 1초마다 묻는다. 기본값(5초)이면 묻는 순간에 연결이 끊길 때가 있다
CMD ["uvicorn", "dog_maker.server:app", "--host", "0.0.0.0", "--port", "8200", "--timeout-keep-alive", "30"]
