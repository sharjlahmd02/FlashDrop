# FlashDrop

Lightweight, browser-based file sharing. Sender picks a file, gets a QR
code + 6-digit code. Receiver scans or types it, file transfers directly
device-to-device over WebRTC. No accounts, no server-side storage.

```
flashdrop/
├── client/   React (Vite) frontend — UI, QR generation/scanning, WebRTC
└── server/   Node + Express + Socket.io — signaling only (offer/answer/ICE relay)
```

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

1. Sender picks a file → client asks the signaling server for a room →
   gets a 6-digit code, shown as both a QR code and plain digits.
2. Receiver scans the QR (opens `/receive?code=XXXXXX`, auto-joins) or
   types the 6 digits manually.
3. The signaling server introduces the two browsers and relays the
   WebRTC handshake (offer/answer/ICE candidates) — nothing else.
4. Once the peer-to-peer connection is up, the file streams directly
   between the two browsers in 16KB chunks with backpressure handling.
   The server is never in this path.
5. Room closes the moment the transfer finishes, or after 5 minutes of
   inactivity, or if either side disconnects.

## STUN/TURN

Uses Google's public STUN server plus Open Relay Project's free demo TURN
credentials as a NAT fallback (`src/lib/webrtc.js` in the client). Swap in
your own TURN credentials (e.g. from Metered.ca) for production use —
the demo credentials are rate-limited and shared publicly.
