import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import CourtDiagram from "@/components/CourtDiagram";
import { cn } from "@/lib/utils";

/**
 * Sign-in, sign-up and recovery pages: the same court as the landing page, closer up, with the form as a
 * sheet laid over its near end. On phones the sheet fills the screen under the bar.
 */
const AuthLayout = ({ children, wide = false }: { children: ReactNode; wide?: boolean }) => (
  <div className="relative flex min-h-dvh flex-col overflow-clip bg-court-deep text-court-foreground">
    <div className="absolute left-[30rem] top-1/2 hidden h-[82dvh] -translate-y-1/2 bg-court lg:block xl:left-[34rem]" aria-hidden>
      <CourtDiagram orientation="landscape" flush className="h-full w-auto max-w-none text-line" />
    </div>

    <div
      className={cn(
        "relative flex w-full flex-1 flex-col bg-background text-foreground lg:shadow-lg",
        wide ? "lg:max-w-[44rem]" : "lg:max-w-[36rem]"
      )}
    >
      <header className="border-b-4 border-line bg-court-deep px-4 py-4 text-court-foreground sm:px-12 lg:border-0 lg:bg-transparent lg:px-16 lg:pt-10 lg:text-foreground">
        <Link to="/" className="type-display text-[1.875rem] leading-none focus-visible:outline-line lg:focus-visible:outline-ring">
          Smart SAC
        </Link>
      </header>
      <main id="main" className="flex flex-1 flex-col px-4 py-10 sm:px-12 lg:justify-center lg:px-16">
        {/* One size for every field and submit button on these pages */}
        <div className="w-full [&_form_button[type=submit]]:h-12 [&_form_button[type=submit]]:text-base [&_form_input]:h-12 [&_form_input]:text-base">
          {children}
        </div>
      </main>
    </div>
  </div>
);

export default AuthLayout;
