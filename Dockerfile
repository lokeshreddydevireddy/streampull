# ── Stage 1: Build the React frontend ────────────────────────────────────────
FROM node:22-slim AS builder

WORKDIR /app

# Install all deps (including devDependencies for the build)
COPY package.json package-lock.json ./
RUN npm ci

# Copy only what Vite needs to build
COPY vite.config.ts tsconfig.json ./
COPY client ./client

RUN npm run build

# ── Stage 2: Production image ─────────────────────────────────────────────────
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

# Install only production dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy backend source
COPY src ./src

# Browser extension (served as /extension.zip)
COPY extension ./extension

# Copy the pre-built frontend from Stage 1
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/downloads && chown -R node:node /app

ENV NODE_ENV=production
ENV NO_OPEN=1

USER node

EXPOSE 3000

CMD ["npm", "start"]
