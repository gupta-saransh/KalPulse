import "./lib/zod-setup.js";
import "@fontsource-variable/big-shoulders/wght.css";
import "@fontsource-variable/hanken-grotesk/wght.css";
import "./styles/app.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App.js";
import { Boundary, Toaster } from "./components/ui.js";
import { ApiFail, setSignedOutHandler } from "./lib/api.js";
import { startTheme, watchKeyboard } from "./lib/theme.js";

startTheme();
watchKeyboard();

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: (count, error) => count < 2 && !(error instanceof ApiFail && error.status >= 400 && error.status < 500),
    },
  },
});
setSignedOutHandler(() => {
  if (client.getQueryData(["me"])) {
    client.clear();
    client.setQueryData(["me"], null);
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Boundary><App /></Boundary>
        <Toaster />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
