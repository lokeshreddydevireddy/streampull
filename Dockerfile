FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    python3 \
    python3-pip \
    unzip \
  && rm -rf /var/lib/apt/lists/*

RUN pip3 install --no-cache-dir --break-system-packages "yt-dlp[default]"

RUN DENO_INSTALL=/usr/local sh -c "curl -fsSL https://deno.land/install.sh | sh"

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY public ./public

RUN mkdir -p /app/downloads && chown -R node:node /app

ENV NODE_ENV=production
ENV NO_OPEN=1

USER node

EXPOSE 3000

CMD ["npm", "start"]

