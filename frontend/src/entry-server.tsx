import React from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import App from "./App";
import { RootProviders } from "./RootProviders";

export function renderHome() {
  return renderToString(
    <React.StrictMode>
      <StaticRouter location="/">
        <RootProviders prerendered>
          <App />
        </RootProviders>
      </StaticRouter>
    </React.StrictMode>,
  );
}
