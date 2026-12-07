FROM mcr.microsoft.com/devcontainers/javascript-node:24-bookworm

# bubblewrap e socat: dependências do sandbox do Claude Code no Linux.
# Sem sudo para o usuário node: o agente não pode instalar pacotes nem mudar a configuração gerenciada abaixo.
RUN apt-get update \
  && apt-get install -y --no-install-recommends bubblewrap socat \
  && rm -rf /var/lib/apt/lists/* \
  && rm -f /etc/sudoers.d/node

COPY managed-settings.json /etc/claude-code/managed-settings.json

RUN npm install --global @anthropic-ai/claude-code@2.1.332

# O volume nomeado herda o dono deste diretório.
RUN install -d -o node -g node /home/node/.claude
