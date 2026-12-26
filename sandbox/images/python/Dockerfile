FROM python:3.13-slim-bookworm
RUN pip install --no-cache-dir pytest==9.* ruff==0.* mypy==1.*
RUN groupadd --gid 10001 sandbox && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin sandbox \
  && find / -xdev -perm /6000 -type f -exec chmod a-s {} +
USER 10001:10001
CMD ["true"]
