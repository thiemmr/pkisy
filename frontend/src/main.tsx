import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { LanguageProvider } from "./i18n";
import { AccountProvider } from "./Account";
import { BillingProvider } from "./Billing";
import { ThemeProvider } from "./theme";
import "./account.css";
import "./styles.css";
import "./designer.css";
import "./analysis.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <LanguageProvider>
          <AccountProvider>
            <BillingProvider>
              <App />
            </BillingProvider>
          </AccountProvider>
        </LanguageProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

import "./modes.css";
import "./brand.css";
