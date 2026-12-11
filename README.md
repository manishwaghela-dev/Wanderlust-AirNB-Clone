# WanderLust — Accommodation Booking Platform & AI Travel Concierge

A full-stack Node.js, Express 5, MongoDB, and EJS accommodation booking application (Airbnb-inspired) enhanced with **Google Gemini AI (`@google/genai`)** search, host copywriting, review summarization, and interactive concierge Q&A.

---

## Features

- **Listings & Discovery**
  - Create, edit, and delete property listings with photo upload (`multer`) or external HTTPS image URLs.
  - Browse by category (`Beachfront`, `Mountain`, `City`, `Countryside`, `Luxury`, `Cabins`, `Lakefront`, `Unique Stays`), keyword search, max nightly price, sorting, and pagination.
  - Interactive Leaflet + OpenStreetMap location pins on every listing page.
- **Bookings & Availability**
  - Check-in / check-out date selection with server-side overlap validation, guest capacity checks, automatic night/total calculation, and cancellation.
  - Dedicated **My Trips & Host Reservations** dashboard (`/bookings`).
- **Authentication & Authorization**
  - Salted & hashed accounts with `passport`, `passport-local`, and `passport-local-mongoose`.
  - Persistent MongoDB-backed sessions (`express-session` + `connect-mongo`) and flash alerts (`connect-flash`).
  - Owner-only listing edit/delete and author-only review deletion.
- **Gemini API Integration (`@google/genai` + `gemini-4-hydrogen` / `gemini-3.5-flash-lite`)**
  - **AI Natural-Language Search (`POST /api/ai/search`)**: Translates queries like *"romantic beachfront villa in Italy under 3000"* into structured MongoDB filters plus travel tips.
  - **AI Host Listing Drafter (`POST /api/ai/draft-listing`)**: Generates listing title, description, suggested nightly rate, and amenities from brief host notes.
  - **AI Review Highlights (`POST /api/ai/listings/:id/review-summary`)**: Summarizes guest reviews into key highlights and considerations (cached on the listing document and invalidated on review updates).
  - **AI Property Concierge (`POST /api/ai/listings/:id/concierge`)**: Answers guest questions grounded in property details.
  - **Graceful Fallback**: If `GEMINI_API_KEY` is omitted or the API is unreachable, deterministic local fallbacks keep every workflow operational.
- **Security Hardening**
  - `helmet` security headers & Content Security Policy, `express-rate-limit` on auth and AI routes, Joi input validation, HTTP-only session cookies, and production-safe error handling.

---

## Tech Stack

- **Backend**: Node.js (`>=20`), Express `5.1`, Mongoose `8.x`, Passport, Joi, Multer
- **Frontend**: EJS, `ejs-mate`, Bootstrap `5.3`, Font Awesome `7`, Leaflet `1.9`
- **AI**: `@google/genai` (`Interactions API` with `gemini-4-hydrogen` & `gemini-3.5-flash-lite`)
- **Database**: MongoDB (local or MongoDB Atlas)

---

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and set your values:
   ```bash
   cp .env.example .env
   ```
   Variables:
   - `PORT` (default: `8080`)
   - `NODE_ENV` (`development` or `production`)
   - `MONGO_URL` (e.g., `mongodb://127.0.0.1:27017/wanderlust` or MongoDB Atlas URI)
   - `SESSION_SECRET` (required in production; long random string)
   - `GEMINI_API_KEY` (optional; enables live Gemini API responses)

3. **Seed sample listings (optional)**
   ```bash
   npm run seed
   ```
   Seeds 29 curated properties under a demo host account (`wanderlust_host`).

4. **Run the server**
   ```bash
   npm start
   # or for auto-reload during development:
   npm run dev
   ```
   Visit `http://localhost:8080`.

5. **Run automated integration tests**
   ```bash
   npm test
   ```
   > Note: Tests automatically launch an isolated local `mongod` instance if `TEST_MONGO_URL` is not set.

---

## Deployment Checklist

1. Set `NODE_ENV=production`, `MONGO_URL` (MongoDB Atlas connection string), and a strong `SESSION_SECRET`.
2. Optionally set `GEMINI_API_KEY` for live Gemini AI features.
3. Ensure `npm start` (`node app.js`) is configured as the platform start command.
4. Note on ephemeral filesystems (Render/Railway/Heroku): uploaded photos are stored in `public/uploads/`. For persistent multi-instance media storage in production, mount a persistent disk or wire `multer` to Cloudinary/S3.
5. Verify health via `GET /health`.
