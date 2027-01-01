import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: "hsl(var(--canvas))",
        ink: "hsl(var(--ink))",
        muted: "hsl(var(--muted))",
        line: "hsl(var(--line))",
        brand: "hsl(var(--brand))",
        "brand-strong": "hsl(var(--brand-strong))",
        "brand-soft": "hsl(var(--brand-soft))",
        glow: "hsl(var(--glow))",
      },
      boxShadow: {
        lift: "0 18px 60px -32px hsl(var(--ink) / 0.24)",
      },
      keyframes: {
        enter: { from: { opacity: "0", transform: "translateY(7px)" }, to: { opacity: "1", transform: "translateY(0)" } },
        drift: { "0%, 100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-8px)" } },
      },
      animation: {
        enter: "enter 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both",
        drift: "drift 8s ease-in-out infinite",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
