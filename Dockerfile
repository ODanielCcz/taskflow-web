FROM node:24-alpine AS build
WORKDIR /web
COPY package*.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi \
    && npm ci --no-audit --no-fund
COPY . .
RUN npm run build
FROM nginx:1.28-alpine
EXPOSE 8080
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /web/dist/taskflow-web/browser/ /usr/share/nginx/html/

RUN nginx -t
