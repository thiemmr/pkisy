import type { ReactNode } from "react";
import { ThemeProvider } from "./theme";
import { LanguageProvider } from "./i18n";
import { AccountProvider } from "./Account";
import { BillingProvider } from "./Billing";

// Shared hierarchy is essential: useId and hydration must see the same tree.
export function RootProviders({
  children,
  prerendered = false,
}: {
  children: ReactNode;
  prerendered?: boolean;
}) {
  return (
    <ThemeProvider deferPreferences={prerendered}>
      <LanguageProvider deferPreferences={prerendered}>
        <AccountProvider>
          <BillingProvider>{children}</BillingProvider>
        </AccountProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
