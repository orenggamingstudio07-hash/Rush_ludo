# Rush Ludo

Rush Ludo is a full-stack multiplayer Ludo game platform with real-time gameplay, wallet & pot management, knockout tournaments, round history reporting, and an admin console.

## Project Structure

- `frontend/` — Next.js player frontend (`Rush Ludo` web app)
- `admin/` — React + Vite admin console (`Rush Ludo Admin`)
- `backend/` — Spring Boot 3 + Kotlin reactive game engine & tournament backend
- `rounds-server/` — Node.js + Express read-only round history & admin auth service

## Getting Started

- **Frontend**: `cd frontend && npm install && npm run dev`
- **Admin**: `cd admin && npm install && npm run dev`
- **Rounds Server**: `cd rounds-server && npm install && npm start`
- **Backend**: `cd backend && ./gradlew bootRun`

See each service's README for environment configuration and API details.
