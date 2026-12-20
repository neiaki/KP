# Build image At Cell di luar VPS.
#
# ARSITEKTUR: build Next.js butuh 1,5-2 GB RAM. VPS produksi hanya 2 GB dan
# sudah menjalankan Coolify (panel, PostgreSQL, Redis, Traefik) plus aplikasinya,
# jadi build di sana akan menguras seluruh memori host dan membuat VPS tidak
# merespons. Image ini dibangun di GitHub Actions, lalu Coolify hanya menarik dan
# menjalankannya. Build tidak pernah menyentuh VPS lagi.
#
# Pakai mode webpack karena image produksi dibangun lewat Docker, bukan Nixpacks.

# ---------- base ----------
# Base image di-pin ke digest manifest list, bukan hanya tag, supaya build
# memakai lapisan yang persis sama antar waktu. Naikkan digest secara sadar
# lewat resolusi tag upstream terbaru (docker buildx imagetools inspect).
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

# Bun hanya sebagai package manager dan task runner. Runtime aplikasi tetap
# Node (Next.js, sharp, dan skrip `test` semuanya jalan di Node). Binari
# diambil dari image resmi oven/bun supaya tahap di bawah tidak perlu
# mengunduh apa pun lewat curl. Jalur ini yang dipakai image resmi oven/bun;
# kalau build gagal di COPY ini, periksa dulu isi image oven/bun:1.5.0.
COPY --from=oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 /usr/local/bin/bun /usr/local/bin/bun

# ---------- deps ----------
FROM base AS deps
COPY package.json bun.lock ./
# bun.lock dimigrasi 1:1 dari package-lock.json, jadi resolusinya identik.
# Bun tidak butuh flag legacy-peer-deps: resolvernya menerima kombinasi
# Next 16 + React 19 apa adanya.
RUN bun install --frozen-lockfile

# ---------- prod-deps ----------
# deps di atas wajib lengkap: builder memakai node_modules yang sama untuk
# `next build`, yang butuh typescript dan @tailwindcss/postcss. Tapi image
# runtime tidak boleh membawa toolchain dev, jadi install kedua yang hanya
# memuat dependency runtime dipakai khusus oleh tahap runner. Tanpa ini
# drizzle-kit, typescript, eslint, dan tailwindcss ikut terpasang di produksi.
FROM base AS prod-deps
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# ---------- builder ----------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Batasi heap build supaya tidak keluar jalur heap default yang boros.
ENV NODE_OPTIONS=--max-old-space-size=3072

# Variabel NEXT_PUBLIC_* dibaca Next.js saat `next build` dan NILAI-NYA
# dibekukan ke dalam bundle JavaScript. Kalau env ini tidak ada di tahap build,
# process.env.NEXT_PUBLIC_SENTRY_DSN di src/instrumentation-client.ts akan
# bernilai undefined saat browser memuat skrip, dan Sentry tidak akan pernah
# menyala sama sekali di produksi meski DSN-nya sudah diisi di Coolify.
#
# Build Image workflow mengirim kedua nilai ini lewat build-args. Keduanya
# kosong kalau belum diisi, dan kode sudah ditulis supaya env kosong berarti
# Sentry dilewati tanpa error.
ARG NEXT_PUBLIC_SENTRY_DSN=""
ARG NEXT_PUBLIC_COMMIT_SHA=""
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY=""
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_COMMIT_SHA=$NEXT_PUBLIC_COMMIT_SHA
ENV NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY

RUN bun run build -- --webpack

# ---------- runner ----------
FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Coolify menjalankan health check dengan:
#   curl -s -X GET -f http://localhost:3000/api/health/ready
# dan jatuh ke wget kalau curl tidak ada. node:22-bookworm-slim tidak
# menyediakan keduanya, jadi health check selalu gagal, container ditandai
# unhealthy lalu dibunuh, dan deploy dianggap gagal meski aplikasinya jalan.
# Karena itu curl wajib ada di image runtime.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*

COPY --from=builder --chown=node:node /app/public ./public
# .next sudah berisi output webpack. Folder cache next/image akan ditulis
# runtime oleh user node, jadi harus writable.
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
# Disalin penuh supaya entrypoint di bawah berperilaku sama persis dengan
# build lokal. next.config tidak memakai `output: standalone`, jadi
# node_modules wajib ada. Sumbernya prod-deps, bukan deps, supaya image
# runtime hanya memuat dependency runtime dan toolchain dev tidak ikut
# terpasang.
COPY --from=builder --chown=node:node /app/package.json /app/bun.lock ./

# next.config.ts WAJIB ada di image. Tanpa ini `next start` hanya bergantung pada
# config yang dibekukan di .next/required-server-files.json, sehingga opsi yang
# dibaca runtime seperti poweredByHeader diam-diam kembali ke default dan
# X-Powered-By bocor ke klien.
COPY --from=builder --chown=node:node /app/next.config.ts ./next.config.ts
# tsconfig.json dibutuhkan Next.js untuk resolve path saat runtime.
COPY --from=builder --chown=node:node /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=node:node /app/next-env.d.ts ./next-env.d.ts

USER node

EXPOSE 3000

# Healthcheck sengaja tidak didefinisikan di sini. Coolify memasang healthcheck
# sendiri untuk aplikasi yang dibuild dari Dockerfile, dan image yang punya
# HEALTHCHECK akan bentrok dengan itu sehingga container gagal start.
# Target dan jadwalnya diatur di resource Coolify, bukan di file ini.

# next adalah binari Node (shebang #!/usr/bin/env node), jadi perintah di
# bawah jalan di runtime Node seperti `npm start` sebelumnya, tanpa butuh
# package manager di dalam image runtime.
CMD ["./node_modules/.bin/next", "start"]
