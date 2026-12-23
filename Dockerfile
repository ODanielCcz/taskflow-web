FROM node:24-alpine AS build
WORKDIR /web
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
FROM nginx:1.28-alpine
EXPOSE 8080
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /web/dist/taskflow-web/browser/ /usr/share/nginx/html/

RUN nginx -t
