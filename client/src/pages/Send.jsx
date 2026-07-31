import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  UploadCloud,
  File,
  X,
  Info,
  Copy,
  Check,
  Plus,
  XCircle,
} from "lucide-react";
import { getSocket } from "../lib/socket";
import {
  createPeer,
  sendFiles,
  sendCancelSignal,
  MAX_FILES,
  MAX_TOTAL_SIZE,
} from "../lib/webrtc";
import { formatBytes, truncateFilename } from "../lib/format";
import StatusBanner from "../components/StatusBanner.jsx";
import styles from "./Transfer.module.css";

export default function Send() {
  const [files, setFiles] = useState([]);
  const [stage, setStage] = useState("pick"); // pick | waiting | connecting | transferring | success | error
  const [code, setCode] = useState(null);
  const [progress, setProgress] = useState(0);
  const [activeFileName, setActiveFileName] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pickError, setPickError] = useState("");

  const peerRef = useRef(null);
  const roomCodeRef = useRef(null);
  const doneRef = useRef(false);
  const abortRef = useRef(null);
  const socketCleanupRef = useRef(() => {});

  const cleanupPeer = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupPeer();
      socketCleanupRef.current();
    };
  }, [cleanupPeer]);

  // Warn before leaving the tab mid-transfer — losing the connection means
  // starting over, and closing accidentally is an easy, costly mistake.
  useEffect(() => {
    const handler = (e) => {
      if (stage === "transferring" || stage === "waiting" || stage === "connecting") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [stage]);

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);

  const addFiles = (incoming) => {
    if (!incoming || incoming.length === 0) return;
    setPickError("");

    const combined = [...files, ...incoming];

    if (combined.length > MAX_FILES) {
      setPickError(`You can share up to ${MAX_FILES} files at once.`);
      return;
    }

    const combinedSize = combined.reduce((sum, f) => sum + f.size, 0);
    if (combinedSize > MAX_TOTAL_SIZE) {
      setPickError(
        `That's over the ${formatBytes(MAX_TOTAL_SIZE)} limit per transfer. Remove a file to continue.`
      );
      return;
    }

    // De-dupe by name+size so double-selecting the same file is a no-op.
    const seen = new Set(files.map((f) => `${f.name}:${f.size}`));
    const deduped = incoming.filter((f) => {
      const key = `${f.name}:${f.size}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    setFiles((prev) => [...prev, ...deduped]);
  };

  const removeFile = (idx) => {
    setPickError("");
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    addFiles(Array.from(e.dataTransfer.files || []));
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (_) {
      /* clipboard permission denied — non-critical, code is visible anyway */
    }
  };

  const startSharing = () => {
    if (files.length === 0) return;
    const socket = getSocket();
    setStage("waiting");
    setErrorMsg("");

    const onConnectError = () => {
      setErrorMsg("Can't reach the FlashDrop server. Check your connection and try again.");
      setStage("error");
    };
    socket.on("connect_error", onConnectError);

    socket.emit("create-room", null, (res) => {
      if (!res?.ok) {
        setErrorMsg("Couldn't start a session. Please try again.");
        setStage("error");
        return;
      }
      roomCodeRef.current = res.code;
      setCode(res.code);
    });

    const onPeerJoined = () => {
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
        setProgress(0);
        const controller = new AbortController();
        abortRef.current = controller;
        try {
          await sendFiles(peer, files, {
            signal: controller.signal,
            onFileStart: (_i, file) => setActiveFileName(file.name),
            onProgress: (_i, _filePct, overallPct) => setProgress(overallPct),
          });
          doneRef.current = true;
          socket.emit("transfer-complete", { code: roomCodeRef.current });
          setStage("success");
        } catch (err) {
          if (err?.name === "TransferCancelledError") {
            setErrorMsg(
              err.byPeer
                ? "The receiver cancelled the transfer."
                : "Transfer cancelled."
            );
          } else {
            console.error("[FlashDrop] sendFiles failed:", err);
            setErrorMsg("Connection lost partway through. Please try again.");
          }
          setStage("error");
        } finally {
          abortRef.current = null;
        }
      });

      peer.on("error", (err) => {
        console.error("[FlashDrop] peer error:", err);
        setErrorMsg("Connection lost. Please try again.");
        setStage("error");
      });

      const onPeerLeft = () => {
        if (!doneRef.current) {
          setErrorMsg("The other device disconnected. Please try again.");
          setStage("error");
        }
      };
      socket.once("peer-left", onPeerLeft);

      socketCleanupRef.current = () => {
        socket.off("signal", onSignal);
        socket.off("peer-left", onPeerLeft);
        socket.off("connect_error", onConnectError);
      };
    };
    socket.once("peer-joined", onPeerJoined);

    socket.once("room-expired", () => {
      setErrorMsg("This code expired from inactivity. Generate a new one.");
      setStage("error");
    });
  };

  const cancelTransfer = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      return;
    }
    sendCancelSignal(peerRef.current);
    cleanupPeer();
    socketCleanupRef.current();
    getSocket().emit("leave-room", { code: roomCodeRef.current });
    setErrorMsg("Transfer cancelled.");
    setStage("error");
  };

  const reset = () => {
    cleanupPeer();
    socketCleanupRef.current();
    doneRef.current = false;
    setFiles([]);
    setStage("pick");
    setCode(null);
    setProgress(0);
    setActiveFileName("");
    setErrorMsg("");
    setPickError("");
  };

  const retry = () => {
    cleanupPeer();
    socketCleanupRef.current();
    doneRef.current = false;
    setStage("pick");
    setCode(null);
    setProgress(0);
    setActiveFileName("");
    setErrorMsg("");
  };

  if (stage === "pick") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Send files</h1>

        {files.length > 0 && (
          <div className={styles.fileList}>
            {files.map((f, idx) => (
              <div className={styles.filePreview} key={`${f.name}-${idx}`}>
                <span className={styles.fileIcon} aria-hidden="true">
                  <File size={18} strokeWidth={2} />
                </span>
                <div className={styles.filePreviewText}>
                  <span className={styles.fileName} title={f.name}>
                    {truncateFilename(f.name)}
                  </span>
                  <span className={styles.fileMeta}>{formatBytes(f.size)}</span>
                </div>
                <button
                  type="button"
                  className={styles.clearButton}
                  onClick={() => removeFile(idx)}
                  aria-label={`Remove ${f.name}`}
                >
                  <X size={16} strokeWidth={2} />
                </button>
              </div>
            ))}
          </div>
        )}

        {files.length === 0 ? (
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
              multiple
              className={styles.hiddenInput}
              onChange={(e) => addFiles(Array.from(e.target.files || []))}
            />
            <span className={styles.dropIcon} aria-hidden="true">
              <UploadCloud size={22} strokeWidth={2} />
            </span>
            <span className={styles.dropTitle}>Drag & drop files</span>
            <span className={styles.fileMeta}>or click to browse</span>
          </label>
        ) : (
          <label className={styles.addMoreButton}>
            <input
              type="file"
              multiple
              className={styles.hiddenInput}
              onChange={(e) => addFiles(Array.from(e.target.files || []))}
            />
            <Plus size={15} strokeWidth={2.25} />
            Add more files
          </label>
        )}

        {pickError ? (
          <p className={styles.errorHint}>
            <XCircle size={13} strokeWidth={2} className={styles.errorHintIcon} aria-hidden="true" />
            {pickError}
          </p>
        ) : (
          <p className={styles.hint}>
            <Info size={13} strokeWidth={2} className={styles.hintIcon} aria-hidden="true" />
            Any file type works, up to {formatBytes(MAX_TOTAL_SIZE)} total across{" "}
            {MAX_FILES} files. Larger transfers take longer over peer-to-peer.
          </p>
        )}

        <button
          className={styles.primaryButton}
          disabled={files.length === 0}
          onClick={startSharing}
        >
          {files.length > 1
            ? `Continue with ${files.length} files${totalSize ? ` · ${formatBytes(totalSize)}` : ""}`
            : "Continue"}
        </button>
      </div>
    );
  }

  if (stage === "error") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Send files</h1>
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
      <h1 className={styles.title}>Send files</h1>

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

        {code && (
          <button
            type="button"
            className={styles.codeButton}
            onClick={copyCode}
            aria-label="Copy code"
          >
            <span className={styles.code}>{code}</span>
            {copied ? (
              <Check size={16} strokeWidth={2.5} className={styles.codeCopiedIcon} />
            ) : (
              <Copy size={15} strokeWidth={2} className={styles.codeCopyIcon} />
            )}
          </button>
        )}

        <div className={styles.fileRow}>
          <span className={styles.fileName}>
            {files.length > 1 ? `${files.length} files` : truncateFilename(files[0]?.name || "")}
          </span>
          <span className={styles.fileMeta}>{formatBytes(totalSize)}</span>
        </div>

        {stage === "waiting" && (
          <StatusBanner variant="neutral">Waiting for the receiver to connect…</StatusBanner>
        )}
        {stage === "connecting" && (
          <StatusBanner variant="progress">Connecting…</StatusBanner>
        )}
        {stage === "transferring" && (
          <>
            <StatusBanner variant="progress">
              Sending{files.length > 1 ? ` · ${truncateFilename(activeFileName, 20)}` : ""}… {progress}%
            </StatusBanner>
            <div className={styles.progressTrack}>
              <div className={styles.progressFill} style={{ width: `${progress}%` }} />
            </div>
          </>
        )}
        {stage === "success" && (
          <>
            <StatusBanner variant="success">
              {files.length > 1 ? "All files sent" : "Transfer complete"}
            </StatusBanner>
            <button className={styles.primaryButton} onClick={reset}>
              Send more files
            </button>
          </>
        )}

        {(stage === "waiting" || stage === "connecting" || stage === "transferring") && (
          <button type="button" className={styles.secondaryButton} onClick={cancelTransfer}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
