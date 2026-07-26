import { io } from "socket.io-client";

const SIGNALING_URL =
  import.meta.env.VITE_SIGNALING_URL || "http://localhost:4000";

let socket = null;

export function getSocket() {
  if (!socket) {
    socket = io(SIGNALING_URL, {
      autoConnect: true,
      transports: ["websocket", "polling"],
    });
  }
  return socket;
}
