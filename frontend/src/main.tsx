import React from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { RootProviders } from "./RootProviders";
import "./account.css";
import "./styles.css";
import "./designer.css";
import "./analysis.css";

const root = document.getElementById("root")!;
const prerendered = root.dataset.prerendered === "home";
const app = (
  <React.StrictMode>
    <BrowserRouter>
      <RootProviders prerendered={prerendered}>
        <App />
      </RootProviders>
    </BrowserRouter>
  </React.StrictMode>
);
if (prerendered) hydrateRoot(root, app);
else createRoot(root).render(app);

import "./modes.css";
import "./brand.css";
