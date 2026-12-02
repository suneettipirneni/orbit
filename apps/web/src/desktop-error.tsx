import { createRoot } from "react-dom/client";
import { DesktopMessage } from "./components/workspace/desktop-message";
import "./styles.css";

const query = new URLSearchParams(location.search);
createRoot(document.getElementById("root")!).render(
  <DesktopMessage
    title={query.get("title") || "Orbit could not start"}
    message={query.get("message") || ""}
    answer={() => window.close()}
  />,
);
