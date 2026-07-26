import { Circle, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import styles from "./StatusBanner.module.css";

const VARIANT_ICON = {
  neutral: Circle,
  progress: Loader2,
  success: CheckCircle2,
  error: AlertTriangle,
};

/**
 * variant: 'neutral' | 'progress' | 'success' | 'error'
 * Only one status banner should be visible on screen at a time.
 */
export default function StatusBanner({ variant = "neutral", children }) {
  const Icon = VARIANT_ICON[variant];
  return (
    <div className={`${styles.banner} ${styles[variant]}`} role="status">
      <Icon
        size={15}
        strokeWidth={2.5}
        className={variant === "progress" ? styles.spin : undefined}
        aria-hidden="true"
      />
      <span>{children}</span>
    </div>
  );
}
