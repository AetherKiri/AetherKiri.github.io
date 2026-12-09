import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AetherGames } from "../../app/games-page";
import "../../app/globals.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode><AetherGames /></StrictMode>,
);
