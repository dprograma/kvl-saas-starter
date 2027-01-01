FROM node:24-alpine
ENV NODE_ENV=production TZ=Africa/Lagos DATABASE_FILE=/app/data/shop.db
WORKDIR /app
COPY app ./app
COPY public ./public
RUN mkdir data && chown node:node data
USER node
VOLUME /app/data
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "app/server.js"]
