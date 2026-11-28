import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { OperationProvider } from "./operation";
import "./ui/index.css";

createRoot(document.getElementById("root")!).render(<StrictMode><OperationProvider><App /></OperationProvider></StrictMode>);
