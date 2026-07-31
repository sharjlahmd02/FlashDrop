import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Html5Qrcode } from "html5-qrcode";
import {
  QrCode,
  Keyboard,
  ArrowLeft,
  Download,
  Info,
  File,
  FolderDown,
} from "lucide-react";
import { getSocket } from "../lib/socket";
import { createPeer, receiveFiles, sendCancelSignal } from "../lib/webrtc";
import { formatBytes, truncateFilename } from "../lib/format";
import { isSecureContextForCamera } from "../lib/browserSupport";
import StatusBanner from "../components/StatusBanner.jsx";
import styles from "./Transfer.module.css";

function cameraErrorMessage(err) {
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera access was blocked. Allow camera permission in your browser settings, or enter the code manually.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera found on this device. Enter the code manually instead.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera is already in use by another app. Close it and try again.";
  }
  if (!isSecureContextForCamera()) {
    return "Camera scanning needs a secure (HTTPS) connection. Enter the code manually instead.";
  }
  return "Couldn't access the camera. Enter the code manually instead.";
}

export default function Receive() {
  const [searchParams] = useSearchParams();
  const prefilledCode = searchParams.get("code");

  const [stage, setStage] = useState("choose"); // choose | scan | enter | connecting | transferring | success | error
  const [digits, setDigits] = useState(Array(6).fill(""));
  const [progress, setProgress] = useState(0);
  const [activeFileName, setActiveFileName] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [expectedFiles, setExpectedFiles] = useState([]); // [{name,size,mime}]
  const [completedFiles, setCompletedFiles] = useState([]); // [{blob,name,size}]
  const [zipping, setZipping] = useState(false);

  const peerRef = useRef(null);
  const scannerRef = useRef(null);
  const inputsRef = useRef([]);
  const joinedRef = useRef(false);
  const doneRef = useRef(false);
  const abortRef = useRef(null);
  const socketCleanupRef = useRef(() => {});

  const cleanupPeer = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
  }, []);

  const stopScanner = useCallback(async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch (_) {
        /* already stopped */
      }
      scannerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupPeer();
      stopScanner();
      socketCleanupRef.current();
    };
  }, [cleanupPeer, stopScanner]);

  useEffect(() => {
    const handler = (e) => {
      if (stage === "transferring" || stage === "connecting") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [stage]);

  const joinWithCode = useCallback(
    (code) => {
      if (joinedRef.current) return;
      joinedRef.current = true;
      stopScanner();
      const socket = getSocket();
      setStage("connecting");
      setErrorMsg("");

      const onConnectError = () => {
        joinedRef.current = false;
        setErrorMsg("Can't reach the FlashDrop server. Check your connection and try again.");
        setStage("error");
      };
      socket.on("connect_error", onConnectError);

      socket.emit("join-room", code, (res) => {
        if (!res?.ok) {
          joinedRef.current = false;
          if (res?.error === "not-found") {
            setErrorMsg("That code doesn't match an active transfer. Double-check and try again.");
          } else if (res?.error === "room-full") {
            setErrorMsg("This code is already connected to another device.");
          } else {
            setErrorMsg("Couldn't connect. Please try again.");
          }
          setStage("error");
          return;
        }

        const peer = createPeer({ initiator: false });
        peerRef.current = peer;

        peer.on("signal", (data) => {
          socket.emit("signal", { code, data });
        });

        const onSignal = ({ data }) => peer.signal(data);
        socket.on("signal", onSignal);

        peer.on("connect", async () => {
          setStage("transferring");
          setProgress(0);
          const controller = new AbortController();
          abortRef.current = controller;
          try {
            const results = await receiveFiles(peer, {
              signal: controller.signal,
              onBatchStart: (files) => setExpectedFiles(files),
              onFileStart: (_i, meta) => setActiveFileName(meta.name),
              onFileComplete: (_i, result) =>
                setCompletedFiles((prev) => [...prev, result]),
              onProgress: (_i, _filePct, overallPct) => setProgress(overallPct),
            });
            doneRef.current = true;
            setCompletedFiles(results);
            setStage("success");
          } catch (err) {
            if (err?.name === "TransferCancelledError") {
              setErrorMsg(
                err.byPeer ? "The sender cancelled the transfer." : "Transfer cancelled."
              );
            } else {
              console.error("[FlashDrop] receiveFiles failed:", err);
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
            setErrorMsg("The sender disconnected. Please try again.");
            setStage("error");
          }
        };
        socket.once("peer-left", onPeerLeft);

        const onRoomExpired = () => {
          setErrorMsg("This code expired from inactivity. Ask the sender for a new one.");
          setStage("error");
        };
        socket.once("room-expired", onRoomExpired);

        socketCleanupRef.current = () => {
          socket.off("signal", onSignal);
          socket.off("peer-left", onPeerLeft);
          socket.off("room-expired", onRoomExpired);
          socket.off("connect_error", onConnectError);
        };
      });
    },
    [stopScanner],
  );

  useEffect(() => {
    if (prefilledCode && /^\d{6}$/.test(prefilledCode)) {
      joinWithCode(prefilledCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startScan = async () => {
    setStage("scan");
    setErrorMsg("");
    setTimeout(async () => {
      try {
        const scanner = new Html5Qrcode("qr-reader");
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: 220 },
          (decodedText) => {
            try {
              const url = new URL(decodedText);
              const c = url.searchParams.get("code");
              if (c) {
                joinWithCode(c);
                return;
              }
            } catch (_) {
              // not a URL — treat raw text as the code
            }
            if (/^\d{6}$/.test(decodedText)) {
              joinWithCode(decodedText);
            }
          },
          () => {},
        );
      } catch (err) {
        console.error("[FlashDrop] camera error:", err);
        setErrorMsg(cameraErrorMessage(err));
        setStage("error");
      }
    }, 0);
  };

  const handleDigitChange = (idx, value) => {
    const v = value.replace(/[^0-9]/g, "").slice(0, 1);
    const next = [...digits];
    next[idx] = v;
    setDigits(next);
    if (v && idx < 5) inputsRef.current[idx + 1]?.focus();
    if (next.every((d) => d) && next.join("").length === 6) {
      joinWithCode(next.join(""));
    }
  };

  const handleDigitKeyDown = (idx, e) => {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      inputsRef.current[idx - 1]?.focus();
    }
  };

  const handleDigitPaste = (e) => {
    const pasted = e.clipboardData
      .getData("text")
      .replace(/[^0-9]/g, "")
      .slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(6).fill("");
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setDigits(next);
    const lastIdx = Math.min(pasted.length, 5);
    inputsRef.current[lastIdx]?.focus();
    if (pasted.length === 6) joinWithCode(pasted);
  };

  const retry = () => {
    cleanupPeer();
    stopScanner();
    socketCleanupRef.current();
    joinedRef.current = false;
    doneRef.current = false;
    setDigits(Array(6).fill(""));
    setProgress(0);
    setActiveFileName("");
    setErrorMsg("");
    setExpectedFiles([]);
    setCompletedFiles([]);
    setStage("choose");
  };

  const cancelTransfer = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      return;
    }
    sendCancelSignal(peerRef.current);
    cleanupPeer();
    socketCleanupRef.current();
    setErrorMsg("Transfer cancelled.");
    setStage("error");
  };

  const downloadOne = (result) => {
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = result.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const downloadAllAsZip = async () => {
    if (completedFiles.length === 0) return;
    setZipping(true);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      completedFiles.forEach((f) => zip.file(f.name, f.blob));
      const content = await zip.generateAsync({ type: "blob" });
      downloadOne({ blob: content, name: "flashdrop-files.zip" });
    } catch (err) {
      console.error("[FlashDrop] zip failed:", err);
      // Fall back to downloading files individually rather than leaving the user stuck.
      completedFiles.forEach((f) => downloadOne(f));
    } finally {
      setZipping(false);
    }
  };

  if (stage === "choose") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Receive a file</h1>
        <div className={styles.choiceRow}>
          <button className={styles.choiceCard} onClick={startScan}>
            <span className={styles.choiceIconWrap} aria-hidden="true">
              <QrCode size={20} strokeWidth={2} />
            </span>
            <span>Scan QR</span>
          </button>
          <button
            className={styles.choiceCard}
            onClick={() => setStage("enter")}
          >
            <span className={styles.choiceIconWrap} aria-hidden="true">
              <Keyboard size={20} strokeWidth={2} />
            </span>
            <span>Enter Code</span>
          </button>
        </div>
        <p className={styles.hint}>
          <Info
            size={13}
            strokeWidth={2}
            className={styles.hintIcon}
            aria-hidden="true"
          />
          Ask the sender for their QR code or 6-digit code. Files transfer
          directly to this device — nothing passes through a server.
        </p>
      </div>
    );
  }

  if (stage === "scan") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Scan the sender's QR</h1>
        <div className={styles.card}>
          <div id="qr-reader" className={styles.scanner} />
          <button
            className={styles.secondaryButton}
            onClick={() => {
              stopScanner();
              setStage("choose");
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (stage === "enter") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Enter the code</h1>
        <div className={styles.card}>
          <div className={styles.digitRow}>
            {digits.map((d, idx) => (
              <input
                key={idx}
                ref={(el) => (inputsRef.current[idx] = el)}
                className={styles.digitInput}
                inputMode="numeric"
                maxLength={1}
                value={d}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                onPaste={handleDigitPaste}
                autoFocus={idx === 0}
              />
            ))}
          </div>
          <button
            className={styles.secondaryButton}
            onClick={() => setStage("choose")}
          >
            <ArrowLeft size={14} strokeWidth={2} />
            Back
          </button>
        </div>
      </div>
    );
  }

  if (stage === "error") {
    return (
      <div className={styles.wrap}>
        <h1 className={styles.title}>Receive a file</h1>
        <div className={styles.card}>
          <StatusBanner variant="error">
            {errorMsg || "Something went wrong."}
          </StatusBanner>
          <button className={styles.primaryButton} onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>Receive a file</h1>

      <div className={styles.card}>
        {stage === "connecting" && (
          <StatusBanner variant="progress">Connecting…</StatusBanner>
        )}

        {stage === "transferring" && (
          <>
            <StatusBanner variant="progress">
              Receiving
              {expectedFiles.length > 1
                ? ` · ${truncateFilename(activeFileName, 20)}`
                : ""}
              … {progress}%
            </StatusBanner>
            <div className={styles.progressTrack}>
              <div
                className={styles.progressFill}
                style={{ width: `${progress}%` }}
              />
            </div>
            {expectedFiles.length > 1 && (
              <p className={styles.hint}>
                <Info size={13} strokeWidth={2} className={styles.hintIcon} aria-hidden="true" />
                {completedFiles.length} of {expectedFiles.length} files received so far.
              </p>
            )}
            <button type="button" className={styles.secondaryButton} onClick={cancelTransfer}>
              Cancel
            </button>
          </>
        )}

        {stage === "success" && completedFiles.length > 0 && (
          <>
            <StatusBanner variant="success">
              {completedFiles.length > 1 ? "All files received" : "File received"}
            </StatusBanner>

            {completedFiles.length === 1 ? (
              <div className={styles.fileRow}>
                <span className={styles.fileName} title={completedFiles[0].name}>
                  {truncateFilename(completedFiles[0].name)}
                </span>
                <span className={styles.fileMeta}>
                  {formatBytes(completedFiles[0].blob.size)}
                </span>
              </div>
            ) : (
              <div className={styles.fileList}>
                {completedFiles.map((f, idx) => (
                  <div className={styles.filePreview} key={`${f.name}-${idx}`}>
                    <span className={styles.fileIcon} aria-hidden="true">
                      <File size={18} strokeWidth={2} />
                    </span>
                    <div className={styles.filePreviewText}>
                      <span className={styles.fileName} title={f.name}>
                        {truncateFilename(f.name)}
                      </span>
                      <span className={styles.fileMeta}>{formatBytes(f.blob.size)}</span>
                    </div>
                    <button
                      type="button"
                      className={styles.clearButton}
                      onClick={() => downloadOne(f)}
                      aria-label={`Download ${f.name}`}
                    >
                      <Download size={16} strokeWidth={2} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {completedFiles.length === 1 ? (
              <button className={styles.primaryButton} onClick={() => downloadOne(completedFiles[0])}>
                <Download size={16} strokeWidth={2} />
                Save file
              </button>
            ) : (
              <button className={styles.primaryButton} onClick={downloadAllAsZip} disabled={zipping}>
                <FolderDown size={16} strokeWidth={2} />
                {zipping ? "Zipping…" : "Download all as .zip"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
