import "@workspaces/shared/styles.css";
import "./theme/palettes.css";
import "./theme/background.css";
import "./theme/frames.css";
import "./theme/cat.css";
import "@fontsource-variable/figtree";
import "@fontsource-variable/jetbrains-mono";
import { ToastProvider } from "@workspaces/shared";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
