import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import tailwindAnimate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["class"], // enables dark mode via <html class="dark">
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
  ],
  prefix: "",
  // A tap must not leave a button looking hovered
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      fontFamily: {
        sans: "var(--font-body)",
        display: "var(--font-display)",
      },
      colors: {
        line: {
          DEFAULT: "hsl(var(--line))",
          hover: "hsl(var(--line-hover))",
          foreground: "hsl(var(--line-foreground))",
        },
        court: {
          DEFAULT: "hsl(var(--court))",
          deep: "hsl(var(--court-deep))",
          rule: "hsl(var(--court-rule))",
          foreground: "hsl(var(--court-foreground))",
          muted: "hsl(var(--court-muted))",
          line: "hsl(var(--court-line-text))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",

        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
          hover: "hsl(var(--primary-hover))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          hover: "hsl(var(--destructive-hover))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },

      boxShadow: {
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
      },

      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },

      // Every transition slows down into place
      transitionTimingFunction: { DEFAULT: "var(--ease-out)" },
    },
  },
  plugins: [
    tailwindAnimate,
    // can:hover:... and can:active:... leave a control that is off alone, and also work on links
    plugin(({ addVariant }) => addVariant("can", "&:not(:disabled, [aria-disabled=true])")),
  ],
};

export default config;
