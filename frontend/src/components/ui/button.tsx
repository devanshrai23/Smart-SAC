import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "hit relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[background-color,border-color,color,transform] duration-150 can:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground can:hover:bg-primary-hover",
        destructive: "bg-destructive text-destructive-foreground can:hover:bg-destructive-hover",
        outline: "border border-input bg-card text-foreground can:hover:border-foreground can:hover:bg-accent",
        secondary: "bg-secondary text-secondary-foreground can:hover:bg-accent",
        ghost: "can:hover:bg-accent can:hover:text-accent-foreground",
        link: "text-primary underline-offset-4 can:hover:underline",
        // Primary action on the court band: court-line yellow
        line: "bg-line text-line-foreground can:hover:bg-line-hover focus-visible:outline-line",
        // Secondary action on the court band
        band: "border border-court-muted text-court-foreground can:hover:border-court-foreground can:hover:bg-court-rule focus-visible:outline-line",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-9 px-3",
        lg: "h-12 px-6 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
