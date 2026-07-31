import { Link } from "react-router-dom";
import {
  ArrowUp,
  ArrowDown,
  Wifi,
  ShieldCheck,
  Zap,
  QrCode,
} from "lucide-react";
import styles from "./Home.module.css";

const STEPS = [
  {
    icon: Wifi,
    title: "Same Wi-Fi, both devices",
    desc: "Connect your phone and computer to the same network — that's the only setup step.",
  },
  {
    icon: ArrowUp,
    title: "Sender picks a file",
    desc: "Choose one or more files. FlashDrop generates a QR code and a 6-digit code.",
  },
  {
    icon: QrCode,
    title: "Receiver scans or types it",
    desc: "Scan the QR with a phone camera, or type the 6 digits on any device.",
  },
  {
    icon: Zap,
    title: "Files move directly",
    desc: "A direct peer-to-peer link forms between the two devices and the transfer starts.",
  },
];

export default function Home() {
  return (
    <div className={styles.wrap}>
      <div className={styles.intro}>
        <h1 className={styles.title}>Send files, device to device.</h1>
        <p className={styles.subtitle}>
          PC to phone, PC to PC, phone to phone — no accounts, no cloud
          storage, just a code.
        </p>
      </div>

      <div className={styles.options}>
        <Link to="/send" className={styles.option}>
          <span className={styles.iconWrap} aria-hidden="true">
            <ArrowUp size={20} strokeWidth={2.25} />
          </span>
          <span className={styles.optionTitle}>Send</span>
          <span className={styles.optionDesc}>Share files from this device</span>
        </Link>

        <Link to="/receive" className={styles.option}>
          <span className={styles.iconWrap} aria-hidden="true">
            <ArrowDown size={20} strokeWidth={2.25} />
          </span>
          <span className={styles.optionTitle}>Receive</span>
          <span className={styles.optionDesc}>Scan a code or type one in</span>
        </Link>
      </div>

      <div className={styles.howItWorks}>
        <h2 className={styles.sectionTitle}>How it works</h2>
        <div className={styles.stepsGrid}>
          {STEPS.map((step, idx) => (
            <div className={styles.step} key={step.title}>
              <span className={styles.stepNumber}>{idx + 1}</span>
              <span className={styles.stepIconWrap} aria-hidden="true">
                <step.icon size={17} strokeWidth={2} />
              </span>
              <span className={styles.stepTitle}>{step.title}</span>
              <span className={styles.stepDesc}>{step.desc}</span>
            </div>
          ))}
        </div>
      </div>

      <div className={styles.trustRow}>
        <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
        <span>
          Files never touch a server — they move directly between your
          devices over your local network.
        </span>
      </div>
    </div>
  );
}
