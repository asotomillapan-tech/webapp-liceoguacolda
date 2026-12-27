import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { MotionConfig } from "motion/react";
import { registerSW } from "virtual:pwa-register";
import App from "./App.tsx";
import { initPreventMobileZoom } from "./utils/preventMobileZoom.ts";
import "./index.css";

initPreventMobileZoom();

if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  registerSW({
    immediate: true,
    onRegisterError() {
      // Gracefully ignore SW registration blocks inside restricted preview iframes
    },
  });
}

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </BrowserRouter>
);
