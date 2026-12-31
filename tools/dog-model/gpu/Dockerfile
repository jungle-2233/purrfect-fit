# GPU가 있는 서버에서 3D 강아지를 만드는 이미지. 그 서버가 스스로 만든다(update.sh). 지금 서버의 이미지(../Dockerfile)와는 따로다
# 실행 위치는 tools/dog-model: docker build -f gpu/Dockerfile .
FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /bin/
ENV UV_PYTHON_DOWNLOADS=0 UV_NO_CACHE=1 UV_SYSTEM_PYTHON=1
WORKDIR /app
# GPU용 torch와 NVIDIA 패키지까지 약 6GB. 이 목록이 그대로면 다시 받지 않는다
COPY gpu/requirements.txt ./
RUN uv pip install -r requirements.txt
COPY pyproject.toml ./
COPY src/dog_look ./src/dog_look
COPY src/dog_maker ./src/dog_maker
RUN uv pip install --no-deps .
# DOG_DEVICE를 정해 두면 GPU가 안 잡힐 때 CPU로 몰래 돌지 않고 준비 실패로 남는다. 그러면 지금 서버가 일을 맡기지 않는다
ENV HF_HOME=/models DOG_MAKER_DIR=/dogs DOG_DEVICE=cuda
RUN useradd --create-home app && install -d -o app /models /dogs
# 함께 만드는 강아지 수. update.sh가 서버 크기에 맞춰 바꿔 넣는다. g6.2xlarge에서 3이면 10명이 55초, 4면 46초 걸렸다(gpu/test.sh crowd)
ENV DOG_MAKERS=4
USER app
CMD ["uvicorn", "dog_maker.server:app", "--host", "0.0.0.0", "--port", "8200", "--timeout-keep-alive", "30"]
