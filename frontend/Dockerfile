FROM node:26-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# 화면과 API가 같은 주소를 쓴다. 지우면 판매자센터가 localhost:8000을 부르므로 빈 값으로 둔다
ENV NEXT_PUBLIC_API_URL="" NEXT_TELEMETRY_DISABLED=1
# 브라우저용 카카오 JavaScript 키는 Next.js 빌드 시점에 읽는다.
ARG NEXT_PUBLIC_KAKAO_MAP_KEY
RUN npm run build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
CMD ["node", "server.js"]
