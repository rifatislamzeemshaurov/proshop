# The Django API.
FROM python:3.14-slim AS build
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /venv
COPY requirements.txt .
RUN /venv/bin/pip install --require-hashes -r requirements.txt && /venv/bin/pip uninstall -qy pip

FROM python:3.14-slim
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app

# Amazon's certificate authorities, so the database connection is verified, not just encrypted.
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/rds.pem

# The latest OS security fixes; not root; and no installer lying around.
RUN apt-get update -qq && apt-get upgrade -yqq && rm -rf /var/lib/apt/lists/* \
    && python -m pip uninstall -qy pip --root-user-action=ignore \
    && useradd --system --uid 10001 --no-create-home app

COPY --from=build /venv /venv
COPY manage.py gunicorn.conf.py ./
COPY backend backend
COPY base base

# These values exist only for this one command; nothing is baked into the image.
RUN DJANGO_SECRET_KEY=unused-while-collecting-static-files-0123456789-abcdef SITE_URL=https://build.invalid \
    python manage.py collectstatic --noinput -v 0

USER app
EXPOSE 8000
CMD ["sh", "-c", "python manage.py bootstrap -v 0 && exec gunicorn backend.wsgi"]
