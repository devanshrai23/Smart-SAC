import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import CourtDiagram from "@/components/CourtDiagram";
import { useAuth } from "@/context/AuthContext";

/**
 * The poster: a badminton court, to scale, seen from above, with the name laid across the net. The two near
 * service boxes hold the text and the way in. The grid's columns and rows are the court's own measures in
 * units of 10 cm (see CourtDiagram), and the name is sized in cqw, so all of it grows as one drawing.
 * Phones get one half of the court with the text below the net.
 */
const Login = () => {
  const { authType, isLoading } = useAuth();
  const dashboardPath = authType === "admin" ? "/admin/dashboard" : "/student/dashboard";

  return (
    <div className="flex min-h-dvh flex-col bg-court-deep text-court-foreground">
      <main id="main" className="grid flex-1 place-items-center px-4 pt-4 sm:px-8 lg:pt-8">
        <div className="relative w-full max-w-md bg-court [container-type:inline-size] sm:max-w-xl lg:aspect-[134/61] lg:w-[min(100%,calc((100dvh-8rem)*2.197))] lg:max-w-[100rem]">
          <CourtDiagram orientation="landscape" flush className="absolute inset-0 hidden h-full w-full text-line lg:block" />

          <div className="lg:absolute lg:inset-0 lg:grid lg:grid-cols-[7.6fr_39.6fr_39.6fr_39.6fr_7.6fr] lg:grid-rows-[4.6fr_25.9fr_25.9fr_4.6fr]">
            {/* Phones: half a court, 61 by 67, ending at the net */}
            <div className="relative aspect-[61/67] overflow-hidden lg:static lg:col-span-5 lg:col-start-1 lg:row-start-2 lg:aspect-auto lg:overflow-visible">
              <CourtDiagram orientation="portrait" flush className="absolute inset-x-0 top-0 h-auto w-full text-line lg:hidden" />
              <h1 className="type-display absolute inset-0 flex flex-col items-start justify-center px-[5%] text-[38cqw] lg:relative lg:grid lg:h-full lg:grid-cols-2 lg:items-center lg:px-0 lg:text-[18.9cqw]">
                <span className="lg:pr-[2cqw] lg:text-right">Smart</span> <span className="lg:pl-[2cqw]">SAC</span>
              </h1>
            </div>

            <p className="px-5 pt-7 text-lg leading-relaxed lg:col-start-2 lg:row-start-3 lg:self-center lg:px-[8%] lg:py-0 lg:text-[clamp(1rem,1.3vw,1.375rem)] lg:leading-normal">
              The equipment counter at IIIT Allahabad’s Student Activity Center, online. Check what’s free before you walk over, see when the
              rest is due back, and find someone to play with.
            </p>

            <div className="px-5 pb-8 pt-7 lg:col-start-4 lg:row-start-3 lg:self-center lg:px-[8%] lg:py-0">
              <div className="flex flex-col gap-3 min-[400px]:flex-row min-[400px]:flex-wrap">
                {!isLoading && authType ? (
                  <Button asChild size="lg" variant="line">
                    <Link to={dashboardPath}>Go to your dashboard</Link>
                  </Button>
                ) : (
                  <>
                    <Button asChild size="lg" variant="line">
                      <Link to="/student-login">Sign in</Link>
                    </Button>
                    <Button asChild size="lg" variant="band">
                      <Link to="/student-register">Create an account</Link>
                    </Button>
                  </>
                )}
              </div>
              <p className="mt-4 text-sm text-court-muted">Use your @iiita.ac.in email to create an account.</p>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-4 py-6 text-center text-sm text-court-muted sm:px-8">
        Work at the SAC desk?{" "}
        <Link to="/admin/login" className="hit font-semibold text-court-foreground underline underline-offset-4 hover:text-court-line focus-visible:outline-line">
          Staff sign in
        </Link>
      </footer>
    </div>
  );
};

export default Login;
