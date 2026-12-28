FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /bin/
ENV UV_PYTHON_DOWNLOADS=0 UV_NO_CACHE=1 UV_SYSTEM_PYTHON=1
WORKDIR /app
COPY requirements.txt ./
RUN uv pip install -r requirements.txt
COPY src ./src
USER nobody
# 로그인 확인이 없으므로 바깥에는 열지 않는다. 같은 서버의 백엔드만 부른다 (deploy/compose.yaml)
CMD ["uvicorn", "server:app", "--app-dir", "src", "--host", "0.0.0.0", "--port", "8101"]
