import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { SecondWindow } from "./components/SecondWindow";
import { windowParams } from "./lib/second-window";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";

// Deuxième fenêtre (aperçu seul, écran du présentateur) : un autre affichage, sans le reste de l'application.
const second = windowParams(window.location.search);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {second ? <SecondWindow kind={second.kind} root={second.root} /> : <App />}
    </ErrorBoundary>
  </React.StrictMode>,
);
