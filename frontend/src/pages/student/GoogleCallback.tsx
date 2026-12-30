import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { api, isApiError } from "@/lib/api";
import AuthLayout from "@/components/AuthLayout";
import { FormError } from "@/components/states";

/** Google sends the browser back here. A signed-in student is connecting the account; anyone else is signing in. */
const GoogleCallback = () => {
  const { authType, enter, isLoading } = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(false);
  const connecting = authType === "student";

  useEffect(() => {
    // The code works once, so send it once
    if (isLoading || sent.current) return;
    sent.current = true;
    const answer = new URLSearchParams(search);
    const code = answer.get("code");
    const state = answer.get("state");
    if (!code || !state) {
      setError(answer.get("error") === "access_denied" ? "Google sign-in was cancelled." : "Google didn’t finish the sign-in. Try again.");
      return;
    }
    const finish = async () => {
      if (!connecting) {
        await api.post("/users/google-login", { code, state });
        await enter("student");
        toast.success("Signed in");
        return;
      }
      await api.post("/users/connect-google", { code, state });
      toast.success("Google account connected");
      navigate("/student/profile", { replace: true });
    };
    finish().catch((e) => {
      if (isApiError(e) && e.code === "GOOGLE_NOT_CONNECTED") navigate("/google-sign-up", { replace: true });
      else setError(e instanceof Error ? e.message : "Couldn’t finish with Google. Try again.");
    });
  }, [connecting, enter, isLoading, navigate, search]);

  return (
    <AuthLayout>
      <h1 className="type-title text-5xl sm:text-6xl">{error ? "That didn’t work" : "One moment"}</h1>
      {error ? (
        <div className="mt-8 space-y-5">
          <FormError>{error}</FormError>
          <p>
            <Link to={connecting ? "/student/profile" : "/student-login"} replace className="text-link">
              {connecting ? "Back to your profile" : "Back to sign in"}
            </Link>
          </p>
        </div>
      ) : (
        <p className="mt-3 text-muted-foreground" role="status">
          Checking with Google…
        </p>
      )}
    </AuthLayout>
  );
};

export default GoogleCallback;
