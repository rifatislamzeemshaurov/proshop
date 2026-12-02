# The AI advisor.
FROM python:3.14-slim AS build
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /venv
COPY requirements.txt .
RUN /venv/bin/pip install --require-hashes -r requirements.txt && /venv/bin/pip uninstall -qy pip
# The embedding model travels with the image: no download, and no surprise update, at start-up.
RUN /venv/bin/python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5', cache_dir='/models')" \
    && chmod -R a+rX /models

FROM python:3.14-slim
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    FASTEMBED_CACHE_PATH=/models HF_HUB_OFFLINE=1
WORKDIR /app
# The latest OS security fixes; not root; and no installer lying around.
RUN apt-get update -qq && apt-get upgrade -yqq && rm -rf /var/lib/apt/lists/* \
    && python -m pip uninstall -qy pip --root-user-action=ignore \
    && useradd --system --uid 10001 --no-create-home app

COPY --from=build /venv /venv
COPY --from=build /models /models
COPY api.py catalog.py config.py index.py ./
USER app
EXPOSE 8001
CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8001", "--no-server-header", "--no-access-log", "--timeout-keep-alive", "75"]
