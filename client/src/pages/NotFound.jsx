import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import styles from "./NotFound.module.css";

export default function NotFound() {
  return (
    <div className={styles.wrap}>
      <div className={styles.intro}>
        <span className={styles.iconWrap} aria-hidden="true">
          <Compass size={26} strokeWidth={2} />
        </span>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.subtitle}>
          That page doesn't exist. Head back home to send or receive a file.
        </p>
      </div>
      <Link to="/" className={styles.homeLink}>
        Go home
      </Link>
    </div>
  );
}
