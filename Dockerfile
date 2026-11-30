FROM node:22-slim AS build
WORKDIR /app
COPY frontend/package*.json frontend/
RUN npm --prefix frontend ci
COPY frontend frontend
RUN npm --prefix frontend run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
# LibreOffice turns uploaded PowerPoints into PDFs (backend/src/convertToPdf.js).
# Only the slide-deck part is installed, plus fonts: Carlito and Caladea are
# metric-compatible with Calibri and Cambria, so decks keep their line breaks.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-impress fonts-liberation fonts-dejavu-core \
      fonts-crosextra-carlito fonts-crosextra-caladea \
 && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json backend/
RUN npm --prefix backend ci --omit=dev
COPY backend backend
COPY --from=build /app/frontend/dist frontend/dist
# OpenShift runs with a random UID in group 0; keep files readable by it.
RUN chgrp -R 0 /app && chmod -R g=u /app
USER 1001
EXPOSE 8080
CMD ["node", "backend/src/server.js"]
