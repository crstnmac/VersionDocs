import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { hydrateAuthToken } from "@/lib/auth-storage";

// Load the persisted bearer token from the encrypted vault before rendering,
// so the first session lookup is authenticated.
hydrateAuthToken().finally(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
