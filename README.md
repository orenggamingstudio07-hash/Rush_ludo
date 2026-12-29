# Rush Ludo

Rush Ludo is a full-stack multiplayer Ludo game platform with real-time gameplay, wallet & pot management, knockout tournaments, round history reporting, and an admin console.

## Project Structure

- `client/` — Next.js player frontend (`Rush Ludo` web app)
- `admin/` — React + Vite admin console (`Rush Ludo Admin`)
- `server/` — Spring Boot 3 + Kotlin reactive game engine & tournament backend
- `rounds-server/` — Node.js + Express read-only round history & admin auth service

## Getting Started

- **Client**: `cd client && npm install && npm run dev`
- **Admin**: `cd admin && npm install && npm run dev`
- **Rounds Server**: `cd rounds-server && npm install && npm start`
- **Game Server**: `cd server && ./gradlew bootRun`

See each service's README for environment configuration and API details.
