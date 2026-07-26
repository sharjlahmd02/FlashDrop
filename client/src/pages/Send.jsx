import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { UploadCloud, File, X, Info } from "lucide-react";
import { getSocket } from "../lib/socket";
import { createPeer, sendFile } from "../lib/webrtc";
import StatusBanner from "../components/StatusBanner.jsx";
import styles from "./Transfer.module.css";

const MAX_FILE_SIZE = 2 * 1024 * 1024 * 1024; // 2GB soft cap

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function Send() {
  const [file, setFile] = useState(null);
  const [stage, setStage] = useState("pick"); // pick | waiting | connecting | transferring | success | error
  const [code, setCode] = useState(null);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [dragActive, setDragActive] = useState(false);

  const peerRef = useRef(null);
  const roomCodeRef = useRef(null);
  const doneRef = useRef(false);

  const cleanupPeer = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cleanupPeer();
  }, [cleanupPeer]);

  const handleFile = (f) => {
    if (!f) return;
    if (f.size > MAX_FILE_SIZE) {
      setErrorMsg("That file is over the 2 GB limit.");
      setStage("error");
      return;
    }
    setFile(f);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0];
    handleFile(f);
  };

  const startSharing = () => {
    if (!file) return;
    const socket = getSocket();
    setStage("waiting");

    socket.emit("create-room", null, (res) => {
      if (!res?.ok) {
        setErrorMsg("Couldn't start a session. Try again.");
        setStage("error");
        return;
      }
      roomCodeRef.current = res.code;
      setCode(res.code);
    });

    socket.once("peer-joined", () => {
      setStage("connecting");
      const peer = createPeer({ initiator: true });
      peerRef.current = peer;

      peer.on("signal", (data) => {
        socket.emit("signal", { code: roomCodeRef.current, data });
      });

      const onSignal = ({ data }) => {
        peer.signal(data);
      };
      socket.on("signal", onSignal);

      peer.on("connect", async () => {
        setStage("transferring");
        try {
          await sendFile(peer, file, (pct) => setProgress(pct));
          doneRef.current = true;
          socket.emit("transfer-complete", { code: roomCodeRef.current });
          setStage("success");
        } catch (err) {
          console.error("[FlashDrop] sendFile failed:", err);
          setErrorMsg("Connection lost. Try again.");
          setStage("error");
        }
      });

      peer.on("error", (err) => {
        console.error("[FlashDrop] peer error:", err);
        setErrorMsg("Connection lost. Try again.");
        setStage("error");
      });

      peer._pc?.addEventListener("iceconnectionstatechange", () => {
        console.log("[FlashDrop] ICE state:", peer._pc.iceConnectionState);
      });
      peer._pc?.addEventListener("connectionstatechange", () => {
        console.log("[FlashDrop] connection state:", peer._pc.connectionState);
      });

      socket.once("peer-left", () => {
        if (!doneRef.current) {
          console.warn("[FlashDrop] receiver disconnected (peer-left)");
          setErrorMsg("Connection lost. Try again.");
          setStage("error");
        }
      });
    });

    socket.once("room-expired", () => {
      setErrorMsg("This code expired. Generate a new one.");
      setStage("error");
    });
  };

  const reset = () => {
    cleanupPeer();
    getSocket().off("signal");
    doneRef.current = false;
    setFile(null);
    setStage("pick");
    setCode(null);
    setProgress(0);
    setErrorMsg("");
  };

  const retry = () => {
    cleanupPeer();
    getSocket().off("signal");
    doneRef.current = false;
    setStage("pick");
    setCode(null);
    setProgress(0);
    setErrorMsg("");
  };

  if (stage === "pick") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Send a file</h1>

        {file ? (
          <div className={styles.filePreview}>
            <span className={styles.fileIcon} aria-hidden="true">
              <File size={18} strokeWidth={2} />
            </span>
            <div className={styles.filePreviewText}>
              <span className={styles.fileName}>{file.name}</span>
              <span className={styles.fileMeta}>{formatBytes(file.size)}</span>
            </div>
            <button
              type="button"
              className={styles.clearButton}
              onClick={() => setFile(null)}
              aria-label="Remove file"
            >
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        ) : (
          <label
            className={`${styles.dropzone} ${dragActive ? styles.dropzoneActive : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
          >
            <input
              type="file"
              className={styles.hiddenInput}
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <span className={styles.dropIcon} aria-hidden="true">
              <UploadCloud size={22} strokeWidth={2} />
            </span>
            <span className={styles.dropTitle}>Drag & drop a file</span>
            <span className={styles.fileMeta}>or click to browse</span>
          </label>
        )}

        <p className={styles.hint}>
          <Info size={13} strokeWidth={2} className={styles.hintIcon} aria-hidden="true" />
          Any file type is supported, up to 2 GB. Larger files take longer
          over a peer-to-peer connection.
        </p>

        <button
          className={styles.primaryButton}
          disabled={!file}
          onClick={startSharing}
        >
          Continue
        </button>
      </div>
    );
  }

  if (stage === "error") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Send a file</h1>
        <div className={styles.card}>
          <StatusBanner variant="error">{errorMsg || "Something went wrong."}</StatusBanner>
          <button className={styles.primaryButton} onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>Send a file</h1>

      <div className={styles.card}>
        <div className={`${styles.qrCard} ${stage === "waiting" ? styles.qrCardPulse : ""}`}>
          {code ? (
            <QRCodeSVG
              value={`${window.location.origin}/receive?code=${code}`}
              size={196}
              fgColor="#1E1E2E"
              bgColor="#FFFFFF"
            />
          ) : (
            <div className={styles.qrPlaceholder} />
          )}
        </div>

        {code && <div className={styles.code}>{code}</div>}

        <div className={styles.fileRow}>
          <span className={styles.fileName}>{file?.name}</span>
          <span className={styles.fileMeta}>{formatBytes(file?.size || 0)}</span>
        </div>

        {stage === "waiting" && (
          <StatusBanner variant="neutral">Waiting for receiver to scan…</StatusBanner>
        )}
        {stage === "connecting" && (
          <StatusBanner variant="progress">Connecting…</StatusBanner>
        )}
        {stage === "transferring" && (
          <>
            <StatusBanner variant="progress">Sending file… {progress}%</StatusBanner>
            <div className={styles.progressTrack}>
              <div className={styles.progressFill} style={{ width: `${progress}%` }} />
            </div>
          </>
        )}
        {stage === "success" && (
          <>
            <StatusBanner variant="success">Transfer complete</StatusBanner>
            <button className={styles.primaryButton} onClick={reset}>
              Send another file
            </button>
          </>
        )}
      </div>
    </div>
  );
}
