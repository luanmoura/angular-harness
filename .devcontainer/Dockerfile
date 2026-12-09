FROM mcr.microsoft.com/devcontainers/javascript-node:24-bookworm

# bubblewrap and socat: dependencies of the Claude Code sandbox on Linux.
# No sudo for the node user: the agent cannot install packages or change the managed configuration below.
RUN apt-get update \
  && apt-get install -y --no-install-recommends bubblewrap socat \
  && rm -rf /var/lib/apt/lists/* \
  && rm -f /etc/sudoers.d/node

COPY managed-settings.json /etc/claude-code/managed-settings.json

RUN npm install --global @anthropic-ai/claude-code@2.1.332

# The named volume inherits the owner of this directory.
RUN install -d -o node -g node /home/node/.claude
