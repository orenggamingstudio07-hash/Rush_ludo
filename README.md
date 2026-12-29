# Rush Ludo

Rush Ludo is a full-stack multiplayer Ludo game platform with real-time gameplay, wallet & pot management, knockout tournaments, round history reporting, and an admin console.

## Project Structure

- `frontend/` — Next.js player frontend (`Rush Ludo` web app)
- `admin/` — React + Vite admin console (`Rush Ludo Admin`)
- `backend/` — Spring Boot 3 + Kotlin reactive game engine & tournament backend
- `admin-backend/` — Node.js + Express admin backend (auth, profit/loss, settings) & round history service

## Getting Started

- **Frontend**: `cd frontend && npm install && npm run dev`
- **Admin**: `cd admin && npm install && npm run dev`
- **Admin Backend**: `cd admin-backend && npm install && npm start`
- **Backend**: `cd backend && ./gradlew bootRun`

See each service's README for environment configuration and API details.
