import { Component } from "react";
import { RefreshCw } from "lucide-react";
import styles from "./UnsupportedBrowser.module.css";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error("[FlashDrop] unhandled error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className={styles.wrap}>
          <h1 className={styles.title}>Something went wrong</h1>
          <p className={styles.desc}>
            FlashDrop hit an unexpected error. Reloading usually fixes it —
            your files were never uploaded anywhere, so there's nothing to
            lose.
          </p>
          <button
            type="button"
            className={styles.reloadButton}
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={15} strokeWidth={2} />
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
