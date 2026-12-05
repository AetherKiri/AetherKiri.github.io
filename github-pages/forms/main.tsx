import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AetherForms } from "../../app/forms-page";
import "../../app/globals.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode><AetherForms /></StrictMode>,
);
