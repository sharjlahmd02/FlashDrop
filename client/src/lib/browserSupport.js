/**
 * FlashDrop needs WebRTC data channels to move files peer-to-peer.
 * A handful of older or locked-down browsers (older Safari on managed
 * devices, some in-app webviews) don't support it — better to say so
 * clearly than to let the transfer silently fail later.
 */
export function isWebRTCSupported() {
  return (
    typeof window !== "undefined" &&
    typeof window.RTCPeerConnection === "function" &&
    typeof navigator !== "undefined" &&
    typeof window.indexedDB !== "undefined"
  );
}

export function isSecureContextForCamera() {
  if (typeof window === "undefined") return false;
  return window.isSecureContext || window.location.hostname === "localhost";
}
