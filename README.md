# FlashDrop

Lightweight, browser-based file sharing. Sender picks one or more files,
gets a QR code + 6-digit code. Receiver scans or types it, files transfer
directly device-to-device over WebRTC. No accounts, no server-side storage.

```
flashdrop/
├── client/   React (Vite) frontend — UI, QR generation/scanning, WebRTC
└── server/   Node + Express + Socket.io — signaling only (offer/answer/ICE relay)
```

## Features

- **PC ↔ phone, PC ↔ PC, phone ↔ phone** — anything on the same network
- **Multi-file transfers** — send up to 20 files / 3GB total in one go,
  with a "download all as .zip" option on the receiving end
- **QR code or 6-digit code** — whichever's easier on the device you're on
- **Live progress** — per-file and overall percentage while a transfer runs
- **Cancel anytime** — either side can cancel mid-transfer; the other side
  is notified immediately instead of waiting on a timeout
- **Copy-to-clipboard code**, drag-and-drop, and automatic filename
  truncation so long names never overflow the UI
- **Clear, specific errors** — camera permission denied, code not found,
  connection lost, server unreachable, etc. are all called out by name
- **Unsupported-browser and crash screens** — the app never fails silently

## Quick start (local)

Terminal 1 — signaling server:
```bash
cd server
npm install
npm start          # http://localhost:4000
```

Terminal 2 — frontend:
```bash
cd client
npm install
cp .env.example .env
npm run dev         # http://localhost:5173
```

Open http://localhost:5173 in two browser tabs (or two devices on the
same network, using your machine's LAN IP instead of localhost) to try a
transfer between them.

> Camera-based QR scanning needs HTTPS (or `localhost`) — plain HTTP over
> a LAN IP will block camera access, but the 6-digit code entry still
> works everywhere.

## Deployment (matches the $0 architecture in the spec)

| Piece | Where | Why |
|---|---|---|
| `client/` | Vercel | static hosting, free |
| `server/` | Render.com / Fly.io / Railway | needs persistent WebSockets, which Vercel serverless functions don't support |

1. Deploy `server/` first, note its public URL.
2. Deploy `client/` with `VITE_SIGNALING_URL=<your server URL>` set as a
   build-time environment variable.

## How a transfer works

1. Sender picks one or more files → client asks the signaling server for
   a room → gets a 6-digit code, shown as both a QR code and plain digits.
2. Receiver scans the QR (opens `/receive?code=XXXXXX`, auto-joins) or
   types the 6 digits manually.
3. The signaling server introduces the two browsers and relays the
   WebRTC handshake (offer/answer/ICE candidates) — nothing else.
4. Once the peer-to-peer connection is up, files stream directly between
   the two browsers, one after another, in 16KB chunks with backpressure
   handling. The server is never in this path.
5. Room closes the moment the transfer finishes or is cancelled, after 5
   minutes of inactivity, or if either side disconnects.

## STUN/TURN

Uses Google's public STUN server plus Open Relay Project's free demo TURN
credentials as a NAT fallback (`src/lib/webrtc.js` in the client). Swap in
your own TURN credentials (e.g. from Metered.ca) for production use —
the demo credentials are rate-limited and shared publicly.

