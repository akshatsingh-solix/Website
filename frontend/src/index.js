import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import App from "@/App";
import { i18nReady } from "@/i18n";

// MarkHub (the admin) needs the backend at once, and the host may have put it to sleep: start waking it now, while the
// page's code is still loading, rather than on the first data request.
if (/\/admin(\/|$)/.test(window.location.pathname) && process.env.REACT_APP_BACKEND_URL) {
  fetch(`${process.env.REACT_APP_BACKEND_URL}/api/`, { mode: "cors", cache: "no-store" }).catch(() => {});
}

const root = ReactDOM.createRoot(document.getElementById("root"));
// A returning Spanish/French/German visitor waits for their catalogue (from
// cache, usually instant) so the page never flashes in English first.
Promise.race([i18nReady, new Promise((r) => setTimeout(r, 3000))]).then(() => root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
));

// Caching layer for repeat visits (see public/sw.js). Production builds only.
if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${process.env.PUBLIC_URL}/sw.js`, { scope: `${process.env.PUBLIC_URL}/` }).catch(() => {});
  });
}
