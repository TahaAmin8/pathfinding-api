FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build
EXPOSE 3000
# il seed ricrea le tabelle e inserisce i dati demo, poi parte il server
CMD ["sh", "-c", "node dist/seed.js && node dist/server.js"]
