import type { Config } from "tailwindcss";

/*
 * QuizBuilder's look: "honey & ink".
 * `gray` and `amber` are remapped to warm tones so every existing class picks up
 * the identity; `ink` is the dark surface used by the sidebar, sign-in and live stage.
 */
const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
        display: ["var(--font-display)", "var(--font-sans)", "system-ui", "sans-serif"],
      },
      colors: {
        gray: {
          50: "#faf8f5", 100: "#f3f0ea", 200: "#e8e2d9", 300: "#d7cfc3", 400: "#a9a092",
          500: "#7d7467", 600: "#5d564b", 700: "#463f36", 800: "#2e2924", 900: "#1e1a16", 950: "#12100d",
        },
        amber: {
          50: "#fff8eb", 100: "#ffedc6", 200: "#ffda8c", 300: "#ffc44f", 400: "#ffad21",
          500: "#f59400", 600: "#d97300", 700: "#b35400", 800: "#8f420a", 900: "#75370c",
        },
        ink: {
          DEFAULT: "#17130f", 50: "#f6f3ee", 300: "#a39a8c", 400: "#7a7163", 600: "#3a332b",
          700: "#2a241e", 800: "#1f1a15", 900: "#17130f", 950: "#0f0c09",
        },
        // Fresher "leaf" green for correct / open states
        green: {
          50: "#ecfdf5", 100: "#d1fae5", 200: "#a7f3d0", 300: "#6ee7b7", 400: "#34d399",
          500: "#10b981", 600: "#059669", 700: "#047857", 800: "#065f46", 900: "#064e3b",
        },
        brand: { DEFAULT: "#f59400", dark: "#d97300" },
        // Answer colours (live game + student tiles): honey, lagoon, iris, coral
        ans: { a: "#f59400", b: "#0ea5a4", c: "#7c5cff", d: "#f25f5c" },
      },
      boxShadow: {
        soft: "0 1px 2px rgb(30 26 22 / 0.04), 0 4px 16px -4px rgb(30 26 22 / 0.08)",
        lift: "0 2px 4px rgb(30 26 22 / 0.05), 0 12px 32px -8px rgb(30 26 22 / 0.16)",
        glow: "0 6px 20px -4px rgb(245 148 0 / 0.45)",
        "inner-hi": "inset 0 1px 0 rgb(255 255 255 / 0.35)",
      },
      keyframes: {
        rise: { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        pop: { "0%": { transform: "scale(.6)", opacity: "0" }, "70%": { transform: "scale(1.08)", opacity: "1" }, "100%": { transform: "scale(1)" } },
        float: { "0%,100%": { transform: "translateY(0) rotate(var(--r,0deg))" }, "50%": { transform: "translateY(-14px) rotate(var(--r,0deg))" } },
        drift: { "0%": { transform: "translate(0,0) scale(1)" }, "50%": { transform: "translate(4%,-3%) scale(1.08)" }, "100%": { transform: "translate(0,0) scale(1)" } },
        shimmer: { from: { backgroundPosition: "-200% 0" }, to: { backgroundPosition: "200% 0" } },
        "pulse-ring": { "0%": { boxShadow: "0 0 0 0 rgb(245 148 0 / .5)" }, "100%": { boxShadow: "0 0 0 14px rgb(245 148 0 / 0)" } },
      },
      animation: {
        rise: "rise .45s cubic-bezier(.2,.8,.2,1) both",
        pop: "pop .4s cubic-bezier(.2,.8,.2,1) both",
        float: "float 7s ease-in-out infinite",
        drift: "drift 18s ease-in-out infinite",
        shimmer: "shimmer 2.4s linear infinite",
        "pulse-ring": "pulse-ring 1.6s ease-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
