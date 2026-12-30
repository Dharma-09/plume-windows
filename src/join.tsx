// Entry of the Join bar window (join.html).
import { createRoot } from "react-dom/client";
import "./ui/ui.css";
import { useApplyTheme } from "./ui/theme";
import { JoinBar } from "./features/panel/Join";

function Root() {
  useApplyTheme();
  return <JoinBar />;
}

createRoot(document.getElementById("root")!).render(<Root />);
