import Peer from "simple-peer";

// Free public STUN + TURN fallback (Open Relay Project demo credentials).
// For production use, swap in your own TURN credentials (e.g. Metered.ca).
export const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  {
    urls: "turn:openrelay.metered.ca:80",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    urls: "turn:openrelay.metered.ca:443",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];

const CHUNK_SIZE = 16 * 1024; // 16KB — safe default for RTCDataChannel

// Every message sent over the data channel is binary and starts with a
// 1-byte marker. This avoids relying on the transport preserving the
// string/binary distinction of what was sent (it doesn't, reliably,
// across browsers/environments) — every message is unambiguous binary.
const MARKER_CONTROL = 0; // followed by UTF-8 JSON (meta / end)
const MARKER_DATA = 1; // followed by raw file bytes

export function createPeer({ initiator }) {
  return new Peer({
    initiator,
    trickle: true,
    config: { iceServers: ICE_SERVERS },
  });
}

function encodeControl(obj) {
  const json = new TextEncoder().encode(JSON.stringify(obj));
  const framed = new Uint8Array(json.length + 1);
  framed[0] = MARKER_CONTROL;
  framed.set(json, 1);
  return framed;
}

function encodeChunk(chunkBytes) {
  const framed = new Uint8Array(chunkBytes.length + 1);
  framed[0] = MARKER_DATA;
  framed.set(chunkBytes, 1);
  return framed;
}

function decodeMessage(data) {
  const bytes =
    data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data);
  const marker = bytes[0];
  const payload = bytes.subarray(1);
  if (marker === MARKER_CONTROL) {
    return { control: true, msg: JSON.parse(new TextDecoder().decode(payload)) };
  }
  return { control: false, chunk: payload };
}

/**
 * Streams a File over an established simple-peer connection, respecting
 * data-channel backpressure via the stream 'drain' event. Every message
 * (control or data) is sent as framed binary — see marker bytes above.
 */
export function sendFile(peer, file, onProgress) {
  return new Promise((resolve, reject) => {
    peer.write(
      encodeControl({
        type: "meta",
        name: file.name,
        size: file.size,
        mime: file.type || "application/octet-stream",
      })
    );

    let offset = 0;
    const reader = new FileReader();

    const readNext = () => {
      const slice = file.slice(offset, offset + CHUNK_SIZE);
      reader.readAsArrayBuffer(slice);
    };

    reader.onerror = () => reject(reader.error);

    reader.onload = (event) => {
      const chunk = new Uint8Array(event.target.result);
      let ok = true;
      try {
        ok = peer.write(encodeChunk(chunk));
      } catch (err) {
        reject(err);
        return;
      }
      offset += chunk.byteLength;
      onProgress(Math.min(100, Math.round((offset / file.size) * 100)));

      if (offset >= file.size) {
        peer.write(encodeControl({ type: "end" }));
        resolve();
        return;
      }

      if (ok) {
        readNext();
      } else {
        peer.once("drain", readNext);
      }
    };

    readNext();
  });
}

/**
 * Listens on an established simple-peer connection for an incoming file,
 * reporting progress and resolving with a downloadable Blob once complete.
 */
export function receiveFile(peer, onProgress) {
  return new Promise((resolve, reject) => {
    let meta = null;
    let chunks = [];
    let receivedBytes = 0;

    const onData = (data) => {
      try {
        const decoded = decodeMessage(data);
        if (decoded.control) {
          if (decoded.msg.type === "meta") {
            meta = decoded.msg;
            chunks = [];
            receivedBytes = 0;
          } else if (decoded.msg.type === "end") {
            const blob = new Blob(chunks, {
              type: meta?.mime || "application/octet-stream",
            });
            peer.removeListener("data", onData);
            resolve({ blob, name: meta?.name || "download" });
          }
          return;
        }
        chunks.push(decoded.chunk);
        receivedBytes += decoded.chunk.byteLength;
        if (meta?.size) {
          onProgress(
            Math.min(100, Math.round((receivedBytes / meta.size) * 100))
          );
        }
      } catch (err) {
        reject(err);
      }
    };

    peer.on("data", onData);
  });
}
