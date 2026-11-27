# FirstHand live demo

Judges scan a QR code, join a 10-seat savings circle and make a simulated ₦100 contribution.
The projector shows the circle filling up. When all 10 seats are paid, a bulk order for 10 machines is sent.
Everything is in memory in one process: run a single instance only. A restart empties the circle.

## Run locally
```
npm install
ADMIN_TOKEN=secret PUBLIC_URL=http://localhost:3000 npm start
```
Pages: `/screen` (projector), `/join` (phone), `/bank` (lender), `/admin?token=secret` (Seed 6 / Fill / Reset).

## Environment variables
| Name | Default | Notes |
|---|---|---|
| `PORT` | 3000 | Render/Railway set this for you |
| `PUBLIC_URL` | `http://localhost:PORT` | The public https URL, no trailing slash. The QR code points to `PUBLIC_URL/join` |
| `ADMIN_TOKEN` | `demo-admin` | Set a real one when deploying |
| `JOIN_LIMIT` | 5 | Joins per IP per minute. Raise it (e.g. 30) if judges will share one Wi-Fi or hotspot IP |

## Deploy on Render
1. Push this folder to a GitHub repo. New → Web Service → pick the repo.
2. Build command `npm install`, start command `npm start`, instance count **1**.
3. Add env vars `PUBLIC_URL` (the `https://….onrender.com` URL Render gives you), `ADMIN_TOKEN`.
4. Free instances sleep when idle, so open `/screen` well before the demo (or use a paid instance).

## Demo-day checklist
- 09:00: open the deployed `/screen` on the laptop (wakes the server), then `/admin?token=…` → Seed 6.
- Hotspot on; check the QR code with your own phone, then Reset → Seed 6 again.
- On stage: show `/screen`, invite judges to scan, switch to `/bank` after ORDER_SENT. If fewer than 4 judges join, press Fill.
- Backup: a 30-second screen recording of a full run, saved offline on the laptop.
