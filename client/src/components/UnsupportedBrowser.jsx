import { AlertTriangle } from "lucide-react";
import styles from "./UnsupportedBrowser.module.css";

export default function UnsupportedBrowser() {
  return (
    <div className={styles.wrap}>
      <span className={styles.iconWrap} aria-hidden="true">
        <AlertTriangle size={26} strokeWidth={2} />
      </span>
      <h1 className={styles.title}>This browser isn't supported</h1>
      <p className={styles.desc}>
        FlashDrop needs peer-to-peer connections (WebRTC) to send files
        directly between devices. Your current browser doesn't support
        that. Try the latest version of Chrome, Firefox, Edge, or Safari.
      </p>
    </div>
  );
}
