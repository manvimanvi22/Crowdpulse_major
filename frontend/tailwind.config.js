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
        teal: v("teal"),
        amber: v("amber"),
        coral: v("coral"),
        sky: v("sky"),
        signal: {
          green: v("green"),
          yellow: v("yellow"),
          orange: v("orange"),
          red: v("red"),
        },
      },
      fontFamily: {
        sans: ["IBM Plex Sans", "Segoe UI", "system-ui", "sans-serif"],
        mono: ["IBM Plex Mono", "ui-monospace", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
