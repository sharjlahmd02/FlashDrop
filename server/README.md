# FlashDrop — Signaling Server

Node.js + Express + Socket.io. Only exchanges WebRTC offer/answer/ICE
candidates between two peers by 6-digit room code — no file data ever
touches this server.

## Setup

```bash
npm install
npm start
```

Runs at http://localhost:4000 by default. Set `PORT` to change it.

## Deploy

Deploy to Render.com, Fly.io, or Railway (any host with persistent
WebSocket support — Vercel serverless functions won't work here since
Socket.io needs a long-lived connection).

After deploying, point the client's `VITE_SIGNALING_URL` at this
server's public URL.

## Behavior

- `create-room` — sender requests a room, gets back a 6-digit code
- `join-room` — receiver joins by code
- `signal` — relays WebRTC offer/answer/ICE candidates between the two
  sockets in a room
- `transfer-complete` — either side reports completion; the room is
  torn down immediately
- Rooms expire automatically after 5 minutes of inactivity, or
  immediately when either peer disconnects
