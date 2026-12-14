# syntax=docker/dockerfile:1
# Central de Atendimento - backup diário do MariaDB (sistema) e do PostgreSQL (Evolution).
# Base: postgres alpine (traz o pg_dump na mesma versão do servidor) + cliente MariaDB.
FROM postgres:18.7-alpine@sha256:160c9d77c84f677c94b26bd4756374f9e5a482a2d225b727776e4d8ad864bf58
# Correções de segurança do Alpine + cliente MariaDB. O gosu não é usado (o container roda com usuário fixo).
# Alpine remove versões antigas de pacotes ao publicar patches de segurança.
# A pipeline passa a data do build: muda a cada dia e força o apk upgrade abaixo a rodar de novo,
# em vez de reaproveitar a camada em cache (que ficaria com pacotes desatualizados).
ARG APK_REFRESH=local
# hadolint ignore=DL3018
RUN apk upgrade --no-cache && apk add --no-cache mariadb-client tzdata && rm -f /usr/local/bin/gosu
COPY --chmod=0755 backup.sh /usr/local/bin/backup.sh
LABEL org.opencontainers.image.title="chat-whatsapp-backup" \
      org.opencontainers.image.description="Central de Atendimento WhatsApp - Backup diario do MariaDB e PostgreSQL" \
      org.opencontainers.image.licenses="MIT"
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/backup.sh"]
CMD ["loop"]
