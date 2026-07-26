import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Html5Qrcode } from "html5-qrcode";
import { QrCode, Keyboard, ArrowLeft, Download, Info } from "lucide-react";
import { getSocket } from "../lib/socket";
import { createPeer, receiveFile } from "../lib/webrtc";
import StatusBanner from "../components/StatusBanner.jsx";
import styles from "./Transfer.module.css";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function Receive() {
  const [searchParams] = useSearchParams();
  const prefilledCode = searchParams.get("code");

  const [stage, setStage] = useState("choose"); // choose | scan | enter | connecting | transferring | success | error
  const [digits, setDigits] = useState(Array(6).fill(""));
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [result, setResult] = useState(null); // { blob, name }

  const peerRef = useRef(null);
  const scannerRef = useRef(null);
  const inputsRef = useRef([]);
  const joinedRef = useRef(false);
  const doneRef = useRef(false);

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
    };
  }, [cleanupPeer, stopScanner]);

  const joinWithCode = useCallback(
    (code) => {
      if (joinedRef.current) return;
      joinedRef.current = true;
      stopScanner();
      const socket = getSocket();
      setStage("connecting");

      socket.emit("join-room", code, (res) => {
        if (!res?.ok) {
          joinedRef.current = false;
          if (res?.error === "not-found") {
            setErrorMsg("Code not found. Check and try again.");
          } else if (res?.error === "room-full") {
            setErrorMsg("This code is already in use.");
          } else {
            setErrorMsg("Connection lost. Try again.");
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
          try {
            const { blob, name } = await receiveFile(peer, (pct) =>
              setProgress(pct),
            );
            doneRef.current = true;
            setResult({ blob, name });
            setStage("success");
          } catch (err) {
            console.error("[FlashDrop] receiveFile failed:", err);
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
          console.log(
            "[FlashDrop] connection state:",
            peer._pc.connectionState,
          );
        });

        socket.once("peer-left", () => {
          if (!doneRef.current) {
            console.warn("[FlashDrop] sender disconnected (peer-left)");
            setErrorMsg("Connection lost. Try again.");
            setStage("error");
          }
        });

        socket.once("room-expired", () => {
          setErrorMsg("This code expired. Generate a new one.");
          setStage("error");
        });
      });
    },
    [stopScanner],
  );

  useEffect(() => {
    if (prefilledCode && prefilledCode.length === 6) {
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
        const reason = err?.name ? ` (${err.name})` : "";
        setErrorMsg(`Camera access needed to scan a QR code.${reason}`);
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
    getSocket().off("signal");
    joinedRef.current = false;
    doneRef.current = false;
    setDigits(Array(6).fill(""));
    setProgress(0);
    setErrorMsg("");
    setResult(null);
    setStage("choose");
  };

  const downloadFile = () => {
    if (!result) return;
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = result.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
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
              Receiving file… {progress}%
            </StatusBanner>
            <div className={styles.progressTrack}>
              <div
                className={styles.progressFill}
                style={{ width: `${progress}%` }}
              />
            </div>
          </>
        )}

        {stage === "success" && result && (
          <>
            <StatusBanner variant="success">File received</StatusBanner>
            <div className={styles.fileRow}>
              <span className={styles.fileName}>{result.name}</span>
              <span className={styles.fileMeta}>
                {formatBytes(result.blob.size)}
              </span>
            </div>
            <button className={styles.primaryButton} onClick={downloadFile}>
              <Download size={16} strokeWidth={2} />
              Save file
            </button>
          </>
        )}
      </div>
    </div>
  );
}
