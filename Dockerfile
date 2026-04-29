FROM node:20-alpine

WORKDIR /app

RUN corepack enable

COPY package.json ./
RUN pnpm install

COPY . .
RUN pnpm test && pnpm run compile

CMD ["sh", "-c", "pnpm exec vsce package --no-dependencies --allow-missing-repository --out /out/"]
