import logo from "@/assets/google.svg";
import { Button, type ButtonProps } from "@/components/ui/button";

/** Google's rules for this button: these words, and its logo in its own colours */
const GoogleButton = (props: ButtonProps) => (
  <Button variant="outline" {...props}>
    <img src={logo} alt="" className="size-5" />
    Continue with Google
  </Button>
);

export default GoogleButton;
