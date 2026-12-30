import { useState } from "react";
import { goToGoogle } from "@/lib/google";
import GoogleButton from "@/components/GoogleButton";
import { FormError } from "@/components/states";

/** Sign in or sign up with Google, for the pages people see before they're signed in */
const ContinueWithGoogle = () => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setError(null);
    setPending(true);
    try {
      await goToGoogle("/users/start-google-login");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t reach Google. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-2">
      {error && <FormError>{error}</FormError>}
      <GoogleButton type="button" size="lg" className="w-full" disabled={pending} onClick={go} />
      <p className="text-sm text-muted-foreground">Use your own Gmail, with no password. The first time, a code to your college email confirms you’re a student.</p>
    </div>
  );
};

export default ContinueWithGoogle;
