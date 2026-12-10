/** @type {import('tailwindcss').Config} */
// Every colour is a CSS variable (RGB triplet) so light/dark themes swap without touching components.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: v("canvas"),
        panel: v("panel"),
        soft: v("soft"),
        line: v("line"),
        ink: v("ink"),
        mist: v("mist"),
        accent: v("accent"),
        "on-accent": v("on-accent"),
        tint1: v("tint1"),
        tint2: v("tint2"),
        tint3: v("tint3"),
        tint4: v("tint4"),
        signal: {
          green: v("green"),
          yellow: v("yellow"),
          orange: v("orange"),
          red: v("red"),
        },
      },
      fontFamily: {
        sans: ["Public Sans", "Segoe UI", "system-ui", "sans-serif"],
        display: ["Barlow Semi Condensed", "Public Sans", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
