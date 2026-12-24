FROM python:3.13-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/venv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
# Fetch the text recognition models now, so the running container never needs the internet.
RUN /venv/bin/python -c "from rapidocr import RapidOCR; RapidOCR()"

FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libglib2.0-0 libxcb1 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin orivyn && mkdir -p /data /models && chown orivyn /data
COPY --from=build /venv /venv
WORKDIR /app
COPY alembic.ini ./
COPY migrations ./migrations
COPY orivyn ./orivyn
ENV PATH=/venv/bin:$PATH PYTHONPATH=/app PYTHONUNBUFFERED=1 HOME=/tmp ORIVYN_ENV=prod ORIVYN_DATA_DIR=/data
USER orivyn
EXPOSE 8000
CMD ["uvicorn", "orivyn.api:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
