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
# 모델(약 2.3GB)은 처음 켤 때 받아 볼륨에 둔다. 배포할 때마다 다시 받지 않는다
ENV HF_HOME=/models
RUN useradd --create-home app && install -d -o app /models /dogs
USER app
# 사진을 읽고 3D를 만드는 서버. 화면이 1초마다 묻는다. 기본값(5초)이면 묻는 순간에 연결이 끊길 때가 있다
CMD ["uvicorn", "dog_maker.server:app", "--host", "0.0.0.0", "--port", "8200", "--timeout-keep-alive", "30"]
