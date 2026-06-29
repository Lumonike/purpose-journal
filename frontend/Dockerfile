# ─── Dev stage ───────────────────────────────────────────────────────────────
FROM node:20-alpine AS dev

WORKDIR /app
COPY package.json .
RUN npm install

COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev"]

# ─── Build stage ─────────────────────────────────────────────────────────────
FROM node:20-alpine AS build

WORKDIR /app
COPY package.json .
RUN npm install

COPY . .
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

# ─── Prod stage (nginx static) ────────────────────────────────────────────────
FROM nginx:alpine AS prod

COPY --from=build /app/dist /usr/share/nginx/html
# SPA fallback — all paths serve index.html
COPY nginx-spa.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
