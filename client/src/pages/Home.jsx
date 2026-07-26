import { Link } from "react-router-dom";
import { ArrowUp, ArrowDown } from "lucide-react";
import styles from "./Home.module.css";

export default function Home() {
  return (
    <div className={styles.wrap}>
      <div className={styles.intro}>
        <h1 className={styles.title}>Send files, device to device.</h1>
        <p className={styles.subtitle}>No accounts. No storage. Just a code.</p>
      </div>

      <div className={styles.options}>
        <Link to="/send" className={styles.option}>
          <span className={styles.iconWrap} aria-hidden="true">
            <ArrowUp size={20} strokeWidth={2.25} />
          </span>
          <span className={styles.optionTitle}>Send</span>
          <span className={styles.optionDesc}>Share a file from this device</span>
        </Link>

        <Link to="/receive" className={styles.option}>
          <span className={styles.iconWrap} aria-hidden="true">
            <ArrowDown size={20} strokeWidth={2.25} />
          </span>
          <span className={styles.optionTitle}>Receive</span>
          <span className={styles.optionDesc}>Scan a code or type one in</span>
        </Link>
      </div>
    </div>
  );
}
