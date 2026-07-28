import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { hydrateAuthToken } from "@/lib/auth-storage";
import { ToastProvider } from "@/components/toast-provider";

// Load the persisted bearer token from the encrypted vault before rendering,
// so the first session lookup is authenticated.
hydrateAuthToken()
  .catch(() => {
    console.warn("Stored collaboration session could not be restored")
  })
  .then(() => {
    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
      <React.StrictMode>
        <ToastProvider>
          <App />
        </ToastProvider>
      </React.StrictMode>,
    )
  })
