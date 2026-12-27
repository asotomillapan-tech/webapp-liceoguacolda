interface IOSNavigator extends Navigator {
  standalone?: boolean;
}

interface IOSTouchEvent extends TouchEvent {
  scale?: number;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="tab"], [contenteditable="true"]';

/**
 * Prevents pinch-to-zoom and double-tap zoom on mobile devices and installed PWAs
 * (especially iOS Safari/Home Screen WebKit, which ignores user-scalable=no).
 * Preserves single-finger vertical and horizontal scrolling as well as fast taps
 * on interactive controls.
 */
export function initPreventMobileZoom(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (window.navigator as IOSNavigator).standalone === true;

  if (isStandalone) {
    document.documentElement.classList.add("pwa-standalone");
  }

  const isMobileTouch =
    window.matchMedia("(pointer: coarse)").matches ||
    /android|iphone|ipad|ipod|mobile/i.test(window.navigator.userAgent);

  if (!isMobileTouch && !(isStandalone && window.navigator.maxTouchPoints > 0)) {
    return () => {};
  }

  const preventGesture = (event: Event) => {
    event.preventDefault();
  };

  const handleTouchStart = (event: TouchEvent) => {
    if (event.touches.length > 1) {
      event.preventDefault();
    }
  };

  const handleTouchMove = (event: TouchEvent) => {
    const iosEvent = event as IOSTouchEvent;
    if (
      event.touches.length > 1 ||
      (typeof iosEvent.scale === "number" && iosEvent.scale !== 1)
    ) {
      event.preventDefault();
    }
  };

  let lastTouchEnd = 0;
  const handleTouchEnd = (event: TouchEvent) => {
    if (event.touches.length > 0) return;
    const now = Date.now();
    const target = event.target;
    const targetEl =
      target instanceof Element
        ? target
        : target instanceof Node
          ? target.parentElement
          : null;
    const isInteractive = Boolean(targetEl?.closest(INTERACTIVE_SELECTOR));

    if (!isInteractive && now - lastTouchEnd <= 300) {
      event.preventDefault();
    }
    lastTouchEnd = now;
  };

  const nonPassive: AddEventListenerOptions = { passive: false };

  document.addEventListener("gesturestart", preventGesture, nonPassive);
  document.addEventListener("gesturechange", preventGesture, nonPassive);
  document.addEventListener("gestureend", preventGesture, nonPassive);
  document.addEventListener("touchstart", handleTouchStart, nonPassive);
  document.addEventListener("touchmove", handleTouchMove, nonPassive);
  document.addEventListener("touchend", handleTouchEnd, nonPassive);

  return () => {
    document.removeEventListener("gesturestart", preventGesture);
    document.removeEventListener("gesturechange", preventGesture);
    document.removeEventListener("gestureend", preventGesture);
    document.removeEventListener("touchstart", handleTouchStart);
    document.removeEventListener("touchmove", handleTouchMove);
    document.removeEventListener("touchend", handleTouchEnd);
  };
}
