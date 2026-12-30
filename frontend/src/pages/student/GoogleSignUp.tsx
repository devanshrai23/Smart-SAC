import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { googleSignUpSchema, serverFieldErrors, validate, type FieldErrors } from "@/lib/schemas";
import AuthLayout from "@/components/AuthLayout";
import { Field, fieldProps } from "@/components/Field";
import { FormError } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const empty = { fullname: "", username: "", phone_number: "", email: "" };

/** After the first "Continue with Google": what Google can't tell, and a code to the college email */
const GoogleSignUp = () => {
  const navigate = useNavigate();
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const set = (key: keyof typeof empty) => (e: ChangeEvent<HTMLInputElement>) => setValues({ ...values, [key]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const result = validate(googleSignUpSchema, values);
    setErrors(result.errors ?? {});
    if (!result.data) return;
    setPending(true);
    try {
      const { emailDelivered } = await api.post<{ emailDelivered: boolean }>("/users/google-register", result.data);
      navigate(`/verify-email?google=1&email=${encodeURIComponent(result.data.email)}${emailDelivered ? "" : "&dev=1"}`);
    } catch (error) {
      const fields = serverFieldErrors(error);
      setErrors(fields);
      if (Object.keys(fields).length === 0) setFormError(error instanceof Error ? error.message : "Couldn’t create the account. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthLayout>
      <div className="space-y-3">
        <h1 className="type-title text-5xl sm:text-6xl">Finish your account</h1>
        <p className="text-muted-foreground">You do this once. After that, Google signs you in.</p>
        <p className="text-sm">
          Signed up with a password before?{" "}
          <Link to="/student-login?next=/student/profile" className="text-link">
            Sign in and connect Google
          </Link>
        </p>
      </div>
      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        {formError && <FormError>{formError}</FormError>}
        <Field id="fullname" label="Full name" error={errors.fullname}>
          <Input {...fieldProps("fullname", errors.fullname)} autoComplete="name" value={values.fullname} onChange={set("fullname")} disabled={pending} autoFocus />
        </Field>
        <Field id="username" label="Username" error={errors.username}>
          <Input {...fieldProps("username", errors.username)} autoComplete="username" value={values.username} onChange={set("username")} disabled={pending} />
        </Field>
        <Field id="phone_number" label="Phone number" error={errors.phone_number}>
          <Input
            {...fieldProps("phone_number", errors.phone_number)}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            value={values.phone_number}
            onChange={set("phone_number")}
            placeholder="10 digits"
            disabled={pending}
          />
        </Field>
        <Field id="email" label="College email" error={errors.email} hint="We send a code here. Your roll number comes from this email.">
          <Input
            {...fieldProps("email", errors.email, true)}
            type="email"
            autoComplete="off"
            value={values.email}
            onChange={set("email")}
            placeholder="iit2023001@iiita.ac.in"
            disabled={pending}
          />
        </Field>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Sending code…" : "Email me a code"}
        </Button>
      </form>
    </AuthLayout>
  );
};

export default GoogleSignUp;
