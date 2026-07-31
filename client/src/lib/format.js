export function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/**
 * Truncates a filename to a maximum length while preserving the
 * extension, so long names never overflow the UI but stay recognizable.
 * e.g. "quarterly-financial-report-final-v3.pdf" -> "quarterly-financial-fin….pdf"
 */
export function truncateFilename(name, maxLength = 28) {
  if (!name || name.length <= maxLength) return name;

  const lastDot = name.lastIndexOf(".");
  const hasExt = lastDot > 0 && lastDot > name.length - 8; // sane extension length
  const ext = hasExt ? name.slice(lastDot) : "";
  const base = hasExt ? name.slice(0, lastDot) : name;

  const keep = Math.max(4, maxLength - ext.length - 1);
  if (base.length <= keep) return `${base}${ext}`;
  return `${base.slice(0, keep)}\u2026${ext}`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}m ${secs}s`;
}
