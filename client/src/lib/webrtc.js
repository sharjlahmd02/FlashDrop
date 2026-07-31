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
const MARKER_CONTROL = 0; // followed by UTF-8 JSON (batch / file-start / file-end / cancel)
const MARKER_DATA = 1; // followed by raw file bytes

export const MAX_FILES = 20;
export const MAX_TOTAL_SIZE = 3 * 1024 * 1024 * 1024; // 3GB combined per transfer

export class TransferCancelledError extends Error {
  constructor(byPeer = false) {
    super(byPeer ? "The other device cancelled the transfer." : "Transfer cancelled.");
    this.name = "TransferCancelledError";
    this.byPeer = byPeer;
  }
}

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
 * Streams a list of Files over an established simple-peer connection, one
 * after another, respecting data-channel backpressure via the 'drain'
 * event. Every message (control or data) is sent as framed binary.
 *
 * options:
 *   onFileStart(index, file)
 *   onProgress(index, pctForFile, overallPct)
 *   signal: AbortSignal — abort() cancels the whole batch
 */
export function sendFiles(peer, files, { onFileStart, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    let cancelled = false;

    const onAbort = () => {
      cancelled = true;
      try {
        peer.write(encodeControl({ type: "cancel" }));
      } catch (_) {
        /* ignore — connection may already be closing */
      }
      reject(new TransferCancelledError(false));
    };
    signal?.addEventListener("abort", onAbort);

    const onPeerData = (data) => {
      try {
        const decoded = decodeMessage(data);
        if (decoded.control && decoded.msg.type === "cancel") {
          cancelled = true;
          cleanup();
          reject(new TransferCancelledError(true));
        }
      } catch (_) {
        /* not our concern here */
      }
    };
    peer.on("data", onPeerData);

    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      peer.removeListener("data", onPeerData);
    };

    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    let bytesSentSoFar = 0;

    peer.write(
      encodeControl({
        type: "batch",
        count: files.length,
        files: files.map((f) => ({
          name: f.name,
          size: f.size,
          mime: f.type || "application/octet-stream",
        })),
      })
    );

    const sendOne = (index) => {
      if (cancelled) return;
      const file = files[index];
      onFileStart?.(index, file);
      peer.write(
        encodeControl({
          type: "file-start",
          index,
          name: file.name,
          size: file.size,
          mime: file.type || "application/octet-stream",
        })
      );

      let offset = 0;
      const reader = new FileReader();

      const readNext = () => {
        if (cancelled) return;
        const slice = file.slice(offset, offset + CHUNK_SIZE);
        reader.readAsArrayBuffer(slice);
      };

      reader.onerror = () => {
        cleanup();
        reject(reader.error);
      };

      reader.onload = (event) => {
        if (cancelled) return;
        const chunk = new Uint8Array(event.target.result);
        let ok = true;
        try {
          ok = peer.write(encodeChunk(chunk));
        } catch (err) {
          cleanup();
          reject(err);
          return;
        }
        offset += chunk.byteLength;
        bytesSentSoFar += chunk.byteLength;

        const filePct = Math.min(100, Math.round((offset / file.size) * 100));
        const overallPct = totalBytes
          ? Math.min(100, Math.round((bytesSentSoFar / totalBytes) * 100))
          : 100;
        onProgress?.(index, filePct, overallPct);

        if (offset >= file.size) {
          peer.write(encodeControl({ type: "file-end", index }));
          if (index + 1 < files.length) {
            sendOne(index + 1);
          } else {
            peer.write(encodeControl({ type: "batch-end" }));
            cleanup();
            resolve();
          }
          return;
        }

        if (ok) {
          readNext();
        } else {
          peer.once("drain", readNext);
        }
      };

      readNext();
    };

    sendOne(0);
  });
}

/**
 * Listens on an established simple-peer connection for an incoming batch
 * of files, reporting per-file and overall progress, resolving with an
 * array of { blob, name, size } once every file has arrived.
 *
 * options:
 *   onBatchStart(fileList)  — [{name, size, mime}]
 *   onFileStart(index, meta)
 *   onFileComplete(index, { blob, name, size })
 *   onProgress(index, pctForFile, overallPct)
 *   signal: AbortSignal — abort() cancels the whole batch
 */
export function receiveFiles(peer, { onBatchStart, onFileStart, onFileComplete, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    let cancelled = false;
    let batch = null; // [{name, size, mime}]
    let totalBytes = 0;
    let receivedBytesTotal = 0;
    let currentMeta = null;
    let currentChunks = [];
    let currentReceived = 0;
    const results = [];

    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      peer.removeListener("data", onData);
    };

    const onAbort = () => {
      cancelled = true;
      try {
        peer.write(encodeControl({ type: "cancel" }));
      } catch (_) {
        /* ignore */
      }
      cleanup();
      reject(new TransferCancelledError(false));
    };
    signal?.addEventListener("abort", onAbort);

    const onData = (data) => {
      if (cancelled) return;
      try {
        const decoded = decodeMessage(data);
        if (decoded.control) {
          const msg = decoded.msg;
          if (msg.type === "cancel") {
            cancelled = true;
            cleanup();
            reject(new TransferCancelledError(true));
            return;
          }
          if (msg.type === "batch") {
            batch = msg.files;
            totalBytes = batch.reduce((sum, f) => sum + f.size, 0);
            onBatchStart?.(batch);
            return;
          }
          if (msg.type === "file-start") {
            currentMeta = msg;
            currentChunks = [];
            currentReceived = 0;
            onFileStart?.(msg.index, msg);
            return;
          }
          if (msg.type === "file-end") {
            const blob = new Blob(currentChunks, {
              type: currentMeta?.mime || "application/octet-stream",
            });
            const result = { blob, name: currentMeta?.name || "download", size: blob.size };
            results[msg.index] = result;
            onFileComplete?.(msg.index, result);
            currentChunks = [];
            currentMeta = null;
            return;
          }
          if (msg.type === "batch-end") {
            cleanup();
            resolve(results);
            return;
          }
          return;
        }

        currentChunks.push(decoded.chunk);
        currentReceived += decoded.chunk.byteLength;
        receivedBytesTotal += decoded.chunk.byteLength;

        const fileIndex = currentMeta?.index ?? 0;
        const filePct = currentMeta?.size
          ? Math.min(100, Math.round((currentReceived / currentMeta.size) * 100))
          : 0;
        const overallPct = totalBytes
          ? Math.min(100, Math.round((receivedBytesTotal / totalBytes) * 100))
          : 0;
        onProgress?.(fileIndex, filePct, overallPct);
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    peer.on("data", onData);
  });
}

/** Sends a best-effort cancel signal without throwing if the peer is already gone. */
export function sendCancelSignal(peer) {
  try {
    peer?.write(encodeControl({ type: "cancel" }));
  } catch (_) {
    /* peer likely already closed */
  }
}
