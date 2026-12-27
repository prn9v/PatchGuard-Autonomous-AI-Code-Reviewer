# Runs JavaScript and TypeScript tests. The tools come from the project's own lock file.
FROM node:22-bookworm-slim
RUN groupadd --gid 10001 sandbox && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin sandbox \
  && find / -xdev -perm /6000 -type f -exec chmod a-s {} +
USER 10001:10001
CMD ["true"]
