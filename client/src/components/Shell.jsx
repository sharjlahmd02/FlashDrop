import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import styles from "./Shell.module.css";
import flashDropLogo from "./../../public/flashdrop-logo.svg";

export default function Shell({ children }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          <img
            src={flashDropLogo}
            alt="FlashDrop"
            className={styles.logo}
          />
        </Link>
      </header>

      <main className={styles.main}>{children}</main>

      <footer className={styles.footer}>
        <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
        <span>Peer-to-peer · no accounts · nothing stored</span>
        <span className={styles.rights}>
          © 2026 FlashDrop. All rights reserved. Built by{" "}
          
           <a href="https://www.linkedin.com/in/sharjeel-ahmed-b10b8a3ba/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <strong>Sharjeel Ahmed</strong>
          </a>
        </span>
      </footer>
    </div>
  );
}