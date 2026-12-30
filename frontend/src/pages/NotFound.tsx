import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";

/** Past the baseline: the page's only line is the court's back line, and you're outside it */
const NotFound = () => {
  const location = useLocation();

  return (
    <div className="flex min-h-dvh flex-col bg-court-deep text-court-foreground">
      <div className="h-[18dvh] border-b-[0.5rem] border-line bg-court" aria-hidden />
      <main id="main" className="shell flex flex-1 flex-col justify-center py-12">
        <p className="type-display text-[clamp(8rem,34vw,24rem)] leading-[0.8] text-line" aria-hidden>
          Out
        </p>
        <div className="mt-10 flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <h1 className="type-title text-4xl sm:text-5xl">There’s no page here</h1>
            <p className="mt-3 max-w-[60ch] text-court-muted">
              Nothing lives at <code className="break-all font-semibold text-court-foreground">{location.pathname}</code>. The link may be
              old or mistyped.
            </p>
          </div>
          <Button asChild variant="line" size="lg" className="w-fit">
            <Link to="/">Back to Smart SAC</Link>
          </Button>
        </div>
      </main>
    </div>
  );
};

export default NotFound;
