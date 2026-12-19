FROM node:20-slim

RUN apt-get update && apt-get install -y \
    python3 python3-pip \
    ffmpeg \
    curl wget ca-certificates \
    openssl \
    && rm -rf /var/lib/apt/lists/*

RUN pip3 install --break-system-packages "yt-dlp[default]"
RUN yt-dlp --version && ffmpeg -version | head -1

WORKDIR /app

COPY package*.json ./
COPY backend/package*.json ./backend/
RUN npm install

COPY . .

RUN cd backend && npx prisma generate
RUN npm run build

ENV NODE_ENV=production
ENV PORT=9000

EXPOSE 9000

CMD ["npm", "start"]
