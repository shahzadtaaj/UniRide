<p align="center"><img src="mobile/assets/university-logo.png" width="110" alt="Punjab Tianjin University of Technology logo" /></p>

# UniRide – Safe University Peer-to-Peer Carpooling & Commuter Matcher

| | |
|---|---|
| University | Punjab Tianjin University of Technology (PTUT) |
| Project type | Final Year Project |
| Project ID | PTUT-PRJ-071 |
| Domain | Smart Campus, Urban Mobility & IoT |
| Developed by | Shahzad Taj |
| Roll number | 24-ST-001 |
| Email | 24-st-001@students.ptut.pk |

UniRide is a carpooling network for verified students only. Drivers post their daily campus routes and seats. Riders on the same route book a seat and split the fuel cost fairly.

| Part | Tech | Folder |
|---|---|---|
| Mobile app (riders & drivers) | React Native, Expo SDK 58, React Navigation, Leaflet/OpenStreetMap in react-native-webview, socket.io-client | [mobile/](mobile/) |
| Backend API + real-time | Node.js, Express, **MongoDB (Mongoose)**, Socket.IO | [backend/](backend/) |
| Admin web console | Plain HTML/JS, served by the backend at `/admin` | [backend/public/admin/](backend/public/admin/) |
| Live-trip page for family | Leaflet + OpenStreetMap, served at `/share/<token>` | [backend/public/share/](backend/public/share/) |

---

## 1. Run it

### Prerequisites
- Node.js 18+ (tested on Node 24)
- A MongoDB database: a free **MongoDB Atlas** cluster, or MongoDB installed locally
- The **Expo Go** app on your phone (Play Store / App Store). Use the latest version, because the app targets SDK 58.

### Backend
```bash
cd backend
npm install
cp .env.example .env        # then open .env and paste your MongoDB URL into MONGODB_URI
npm run seed                # optional: demo accounts + sample rides
npm run dev                 # API on http://localhost:5000
```
In `.env`, set `ALLOWED_EMAIL_DOMAINS` to your university's email domain (for example `uet.edu.pk`). Only emails from that domain can register. Also set `CAMPUS_NAME`, `CAMPUS_LAT` and `CAMPUS_LNG`.

**Atlas tip:** under *Network Access*, allow your IP address (or `0.0.0.0/0` for testing). Under *Database Access*, create a database user. The URL looks like
`mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/uniride?retryWrites=true&w=majority`

### Mobile app
```bash
cd mobile
npm install
npx expo start
```
Scan the QR code with Expo Go. **Your phone and laptop must be on the same Wi-Fi.** The app finds the backend automatically at `http://<your-laptop-IP>:5000`. If you deploy the backend somewhere, put its URL in `mobile/.env` as `EXPO_PUBLIC_API_URL`.

### Admin console
Open `http://localhost:5000/admin`. Sign-in always asks for a one-time code (2FA).

Roles:
- **Super admin**: everything an admin can do, plus giving or removing admin rights (**Users → Make admin**). Other admins can't moderate a super admin. Create or promote one with:
  ```bash
  npm run create-super-admin -- --email 24-st-001@students.ptut.pk --name "Shahzad Taj" --roll 24-ST-001 --phone +923XXXXXXXXX
  ```
  Emails in `SUPER_ADMIN_EMAILS` also become super admins when they register.
- **Admin**: approves drivers and handles reports, SOS alerts and users. Admins come from `ADMIN_EMAILS`, from a super admin, or from `admin@<domain>` created by `npm run seed`.

### University branding
The logo lives in `mobile/assets/university-logo.png` and `backend/public/brand/university-logo.png`. To change it, replace both files with a square PNG and keep the same name. The university name and project details are in [mobile/src/branding.js](mobile/src/branding.js) and `UNIVERSITY_NAME` in `backend/.env`.

### Demo accounts (after `npm run seed`)
Password for all: `UniRide@2026`. Each email uses the first domain in `ALLOWED_EMAIL_DOMAINS`:
`admin@…` (admin), `hamza@…` (driver), `sara@…` (female driver, same-gender rides), `ayesha@…` (rider).

### Without paid services
Everything works with only a MongoDB URL:
- **Email/SMS:** verification codes, SOS SMS and share links are printed in the backend terminal. In development mode the app also shows the codes in a pop-up. Add SMTP and Twilio keys in `.env` for real delivery.
- **Maps:** without `GOOGLE_MAPS_API_KEY`, routes come from OSRM and address search from OpenStreetMap Nominatim. If those are unreachable, the app falls back to straight-line distance × 1.3 and labels the fare "estimated" (UC-07 E1).

### Tests
```bash
cd backend && npm test      # unit tests: route matching geometry, fare engine, gender filter
cd mobile && npm test       # unit tests: map data and script escaping
```

---

## 2. Architecture

```
Mobile app (Expo) ──HTTPS REST──▶ Express API ──▶ MongoDB
        │                        │   ├─ users, rideoffers (route LineString, 2dsphere index)
        └──WebSocket (Socket.IO)─┘   ├─ riderequests, ratings, reports, blocks
Admin console ─HTTPS + WebSocket─┘   ├─ sosincidents, sharelinks, messages, notifications
Share page (no login) ─HTTPS─────┘   ├─ locationpoints (TTL index: auto-deleted after 90 days)
                                     └─ auditlogs (immutable)
External: Google Maps or OSRM/Nominatim · SMTP · Twilio SMS · Expo Push
```

### Route matching with MongoDB (instead of PostGIS)
Each ride offer stores its driving route as a GeoJSON `LineString` with a `2dsphere` index ([RideOffer.js](backend/src/models/RideOffer.js)). A search ([matching.js](backend/src/services/matching.js)) works in four steps:
1. `$near` on `route` finds open offers whose route passes within the detour radius (default 2 km) of the pickup, inside the time window (default ±20 min), with free seats.
2. The pickup and drop-off are projected onto the route polyline. An offer is kept only if the drop-off is also within the radius **and comes after** the pickup in the direction of travel.
3. Exclusions: blocked users (both directions), your own offers, and gender preferences on either side.
4. Ranking score: 35% detour, 30% time difference, 20% driver rating, 15% price.

### Fare (cost-sharing only, constraint C-3)
`fare = rider km × FARE_PER_KM`. The total from all riders can never exceed `trip km × VEHICLE_COST_PER_KM`, the estimated fuel cost. When riders together would exceed that cap, the fare is split in proportion to distance. The fare is locked when the driver accepts ([fare.js](backend/src/services/fare.js)). Riders pay the driver directly; in-app payments are out of scope for the MVP, as stated in the SRS.

---

## 3. Requirement coverage (SRS → code)

| SRS | Where |
|---|---|
| FR-1.1–1.3 university email + email OTP + SMS OTP (15 min, 5 tries → 15 min lock) | [routes/auth.js](backend/src/routes/auth.js), [services/otp.js](backend/src/services/otp.js), [VerifyScreen](mobile/src/screens/auth/VerifyScreen.js) |
| FR-1.4 student ID photo (encrypted) | `POST /api/users/me/student-id`, [StudentIdScreen](mobile/src/screens/profile/MiscScreens.js) |
| FR-1.5 driver licence + vehicle → admin approval | [routes/drivers.js](backend/src/routes/drivers.js), [admin console](backend/public/admin/app.js) |
| FR-1.6 up to 3 emergency contacts (required during onboarding) | [EmergencyContactsScreen](mobile/src/screens/profile/EmergencyContactsScreen.js) |
| FR-1.7 gender + same-gender-only matching | Profile screen, `genderAllowed()` in matching.js |
| FR-1.8 edit profile, delete account (data erased) | [routes/users.js](backend/src/routes/users.js) |
| FR-2.1–2.5 search, detour filter, ranking, exclusions | [services/matching.js](backend/src/services/matching.js), [ResultsScreen](mobile/src/screens/rider/ResultsScreen.js) |
| FR-2.6 recurring offers | `recurringDays` + `weeks` in `POST /api/offers` |
| FR-3.1–3.8 offers, requests, accept/decline, atomic seat count, notifications, late-cancel score, auto-expiry, start/board/complete | [offers.js](backend/src/routes/offers.js), [requests.js](backend/src/routes/requests.js), [trips.js](backend/src/routes/trips.js), [jobs/scheduler.js](backend/src/jobs/scheduler.js) |
| FR-4.1–4.5 fare, cap, proportional split, locked fare, monthly savings | [services/fare.js](backend/src/services/fare.js), `GET /api/users/me/stats` |
| FR-5.1 live trip share link | `POST /api/share`, [share page](backend/public/share/share.js) |
| FR-5.2 SOS: hold 2 s, SMS to contacts, admin alert, location every 5 s, 10 s false alarm | [SosButton](mobile/src/components/SosButton.js), [routes/safety.js](backend/src/routes/safety.js) |
| FR-5.3 route-deviation alert (> 1 km for > 2 min) | [services/tracking.js](backend/src/services/tracking.js) |
| FR-5.4 ratings (hidden until both rated or 48 h; low rating → reason + report) | safety.js, [RateScreen](mobile/src/screens/RateScreen.js) |
| FR-5.5 / 5.6 report, block, admin warn/suspend/ban + audit trail | safety.js, [routes/admin.js](backend/src/routes/admin.js) |
| FR-5.7 plate + vehicle photo shown before pickup | [TripScreen](mobile/src/screens/TripScreen.js) |
| In-app chat (Month 3) | [ChatScreen](mobile/src/screens/ChatScreen.js), Socket.IO `chat:send` |
| NFR-S2 bcrypt (cost 12) · S3 AES-256-GCM for documents + phone numbers · S4 60 min access / 30 day rotating refresh tokens · S5 lockout after 5 failed logins + admin 2FA · S7 server-side access checks · S8 exact addresses hidden until accepted · S9 256-bit share tokens, expire 15 min after trip · S10 immutable audit log | [middleware/auth.js](backend/src/middleware/auth.js), [utils/crypto.js](backend/src/utils/crypto.js), [models/index.js](backend/src/models/index.js) |
| NFR-PR1 GPS traces auto-deleted after 90 days | MongoDB TTL index on `LocationPoint` |
| NFR-R4 retry with backoff + graceful fallback for maps/SMS | [services/maps.js](backend/src/services/maps.js), [services/notify.js](backend/src/services/notify.js) |
| UC-08 E1 GPS offline queue | TripScreen queues points and sends them in a batch when back online |

---

## 4. Main API endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` · `/verify` · `/resend` · `/login` · `/refresh` · `/logout` · `/forgot-password` · `/reset-password` · `/admin/verify-2fa` | Accounts |
| GET/PATCH/DELETE | `/api/users/me` (+ `/photo`, `/student-id`, `/emergency-contacts`, `/stats`, `/blocks`) | Profile |
| POST | `/api/drivers/apply` | Driver application (multipart) |
| POST | `/api/offers/preview` · `/api/offers` · `/api/offers/:id/cancel` · GET `/api/offers/mine` · `/api/offers/:id` | Ride offers |
| POST | `/api/rides/search` · `/api/rides/quote` · `/api/rides/alerts` | Matching |
| POST | `/api/requests` · `/:id/accept` · `/:id/decline` · `/:id/cancel` · `/:id/board` · GET `/mine` | Seat requests |
| GET/POST | `/api/trips/:offerId` · `/start` · `/location` · `/dropoff/:reqId` · `/no-show/:reqId` · `/complete` | Trip lifecycle |
| POST | `/api/share` · `/api/sos` · `/api/sos/:id/location` · `/cancel` · `/resolve` · `/api/ratings` · `/api/reports` · `/api/blocks` | Safety |
| GET/POST | `/api/chat/:offerId` · `/api/notifications` · `/api/maps/geocode` · `/api/maps/reverse` · `/api/config` | Misc |
| GET/POST | `/api/admin/stats` · `/drivers/pending` · `/drivers/:id/decision` · `/users` · `/users/:id/action` · `/reports` · `/sos` · `/offers` · `/audit` | Admin (2FA) |

Socket.IO events: `trip:join`, `trip:location`, `trip:update`, `chat:send`, `chat:message`, `notification`, `sos:location`; admin-only: `sos:new`, `report:new`, `driver:pending`.

---

## 5. Notes for deployment
- Set `NODE_ENV=production`, a long random `JWT_SECRET` and an `ENCRYPTION_KEY`. **Keep the same `ENCRYPTION_KEY` forever**, otherwise stored documents and phone numbers can't be decrypted. Put the API behind HTTPS; production mode rejects plain HTTP.
- Uploaded files are stored in `backend/uploads/`. Use a persistent disk, or switch to S3 or Supabase Storage.
- Push notifications use the Expo push service. Expo Go on Android does not support remote push from SDK 53 onwards, so make a development build with EAS (`eas build`) to test real push. In-app notifications over the socket work in Expo Go.
- Live tracking runs while the driver keeps the trip screen open (foreground location).
