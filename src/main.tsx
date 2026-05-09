import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SignalHuntGame } from "./SignalHuntGame";
import "./signal-hunt.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SignalHuntGame />
  </StrictMode>,
);
