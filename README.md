# Shipping Portal: pickup and delivery management with route optimization

A full-stack web app I built for **E.J. Walsh & Co. / McKay Group**, a building-supply distributor in Ontario, to replace phone calls and paper slips with one shared system. Staff create pickup and delivery requests, attach purchase orders and photos, and the company driver gets an **optimized route** for the day that respects pickup deadlines and makes sure every package is picked up before it's delivered.

Published with the company's permission. The live system's data, credentials and user accounts are not included.

![Dashboard](docs/screenshots/dashboard.png)

## Features

- **Role-based access.** *Admins* manage users and data, *managers* oversee requests, *drivers* see their route and complete stops, and *users* create and track their own requests.
- **Multi-stop requests.** One request can have several pickups, each with a date, a latest pickup time, a saved or new address, notes and attachments (PO / SO / packing slip photos).
- **Driver route optimization:**
  - A custom heuristic orders all of the day's stops, starting and ending at the warehouse.
  - It scores each next stop on distance, deadline urgency and time windows.
  - A delivery only becomes available once its pickup is in the route, and the heuristic groups pickups before deliveries.
  - The Google Maps Geocoding and Directions APIs (with `optimize: true` waypoints) give real distances, driving times and an interactive map. Geocoding results are cached to reduce API calls.
- **Proof of pickup and delivery.** Drivers mark stops complete and upload photos, which are stored in MongoDB GridFS.
- **Route control.** The route can be recalculated or reordered by hand, and drivers can generate a daily report.
- **Frequent-address suggestions** built from past requests.
- **Scheduled cleanup** of old requests and files.
- **Security:** passwords stored only as bcrypt hashes (admins reset them, never see them), sessions, Helmet headers, rate limiting, input validation with express-validator, CORS allow-list, and secrets loaded only from environment variables.

| Login | New request |
| --- | --- |
| ![Login](docs/screenshots/login.png) | ![New request](docs/screenshots/new-request.png) |

## Architecture

```
Browser (EJS pages + vanilla JS)
        │  HTTPS
        ▼
Express server (server.js)
 ├─ auth & roles ── express-session · bcrypt · helmet · rate limit
 ├─ requests / pickups / deliveries API
 ├─ route optimizer ── custom heuristic + Google Maps Geocoding & Directions
 ├─ file uploads ── multer → MongoDB GridFS
 └─ cleanup service (scheduled)
        │
        ▼
MongoDB Atlas  (or local SQLite when MONGODB_URI is not set)
```

The same code runs on **MongoDB Atlas** in production or **SQLite** on a laptop. The server picks one based on whether `MONGODB_URI` is set.

## Tech stack

Node.js 18 · Express · EJS · MongoDB (GridFS) · SQLite · Google Maps Platform · bcrypt · Helmet · Multer · Nginx + Let's Encrypt (DigitalOcean) · Heroku-ready `Procfile`

## Run it locally

```bash
git clone https://github.com/MohammadPourshahabadi/shipping-portal.git
cd shipping-portal
npm install
cp env.example .env       # then set ADMIN_PASSWORD (and optionally GOOGLE_MAPS_API_KEY, MONGODB_URI)
npm start                 # http://localhost:3000
```

Log in as `admin` with the password you set in `ADMIN_PASSWORD`. If you leave it unset, a one-time password is printed in the terminal. Without `MONGODB_URI`, the app uses a local SQLite file. Without `GOOGLE_MAPS_API_KEY`, everything works except the map and the distance-based route.

## Project layout

| Path | What it is |
| --- | --- |
| `server.js` | Express app: routes, auth, route optimization |
| `mongodb*.js`, `db.js` | Database layer (MongoDB and SQLite), schema, migration, GridFS storage |
| `cleanup-service.js`, `*cleanup*.js` | Scheduled and manual data cleanup |
| `admin-password.js` | Admin password from the environment |
| `remove-plaintext-passwords.js` | One-off cleanup for databases created by older versions |
| `views/` | EJS pages (dashboard, new request, driver route, user management…) |
| `public/` | CSS, client-side JS, images |
| `deploy/` | Scripts for a DigitalOcean server (Node, Nginx, SSL) |
| `docs/` | Deployment guides (DigitalOcean, Heroku, MongoDB Atlas) and screenshots |
