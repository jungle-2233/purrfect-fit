FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /bin/
ENV UV_PYTHON_DOWNLOADS=0 UV_NO_CACHE=1 UV_SYSTEM_PYTHON=1
WORKDIR /app
COPY requirements.txt ./
RUN uv pip install -r requirements.txt
COPY pyproject.toml ./
COPY src/dog_look ./src/dog_look
RUN uv pip install --no-deps .
# 모델(약 2.3GB)은 처음 켤 때 받아 볼륨에 둔다. 배포할 때마다 다시 받지 않는다
ENV HF_HOME=/models
RUN useradd --create-home app && install -d -o app /models
USER app
CMD ["uvicorn", "dog_look.server:app", "--host", "0.0.0.0", "--port", "8100"]
