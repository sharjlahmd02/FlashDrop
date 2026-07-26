const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const { customAlphabet } = require("nanoid");

const PORT = process.env.PORT || 4000;
const ROOM_TTL_MS = 5 * 60 * 1000; // 5 minutes of inactivity
const CODE_LENGTH = 6;
const nanoid = customAlphabet("0123456789", CODE_LENGTH);

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
});

// In-memory room store: code -> { senderSocketId, receiverSocketId, createdAt, lastActivity, timeout }
const rooms = new Map();

function generateUniqueCode() {
  let code;
  do {
    code = nanoid();
  } while (rooms.has(code));
  return code;
}

function scheduleExpiry(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (room.timeout) clearTimeout(room.timeout);
  room.timeout = setTimeout(() => {
    const r = rooms.get(code);
    if (!r) return;
    io.to(code).emit("room-expired");
    rooms.delete(code);
  }, ROOM_TTL_MS);
}

function touchRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  room.lastActivity = Date.now();
  scheduleExpiry(code);
}

app.get("/health", (req, res) => {
  res.json({ ok: true, activeRooms: rooms.size });
});

io.on("connection", (socket) => {
  // Sender creates a room and receives back a code
  socket.on("create-room", (_, callback) => {
    const code = generateUniqueCode();
    rooms.set(code, {
      senderSocketId: socket.id,
      receiverSocketId: null,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      timeout: null,
    });
    socket.join(code);
    socket.data.code = code;
    socket.data.role = "sender";
    scheduleExpiry(code);
    if (typeof callback === "function") callback({ ok: true, code });
  });

  // Receiver attempts to join a room by code
  socket.on("join-room", (code, callback) => {
    const room = rooms.get(code);
    if (!room) {
      if (typeof callback === "function")
        callback({ ok: false, error: "not-found" });
      return;
    }
    if (room.receiverSocketId) {
      if (typeof callback === "function")
        callback({ ok: false, error: "room-full" });
      return;
    }
    room.receiverSocketId = socket.id;
    socket.join(code);
    socket.data.code = code;
    socket.data.role = "receiver";
    touchRoom(code);
    if (typeof callback === "function") callback({ ok: true, code });
    io.to(room.senderSocketId).emit("peer-joined");
  });

  // Relay WebRTC signaling data (offer/answer/ICE candidates) between peers
  socket.on("signal", ({ code, data }) => {
    const room = rooms.get(code);
    if (!room) return;
    touchRoom(code);
    const targetId =
      socket.id === room.senderSocketId
        ? room.receiverSocketId
        : room.senderSocketId;
    if (targetId) {
      io.to(targetId).emit("signal", { data });
    }
  });

  // Transfer progress / completion pings, used only to keep the room alive
  // and to let the server clean up promptly once done
  socket.on("transfer-complete", ({ code }) => {
    const room = rooms.get(code);
    if (!room) return;
    io.to(code).emit("transfer-complete");
    if (room.timeout) clearTimeout(room.timeout);
    rooms.delete(code);
  });

  socket.on("disconnect", () => {
    const code = socket.data.code;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    io.to(code).emit("peer-left");
    if (room.timeout) clearTimeout(room.timeout);
    rooms.delete(code);
  });
});

server.listen(PORT, () => {
  console.log(`FlashDrop signaling server listening on port ${PORT}`);
});
