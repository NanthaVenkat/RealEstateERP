import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { 50: "#f1f4f9", 100: "#dfe6f1", 200: "#c0cde3", 300: "#93a9cd", 400: "#5f7cb0", 500: "#3f5d95", 600: "#2f477a", 700: "#263a63", 800: "#1c2b4a", 900: "#142037", 950: "#0c1424" },
        accent: { 50: "#fff6ed", 100: "#ffead4", 200: "#fed1a8", 300: "#fdb071", 400: "#fb8a3c", 500: "#f26b16", 600: "#e3530c", 700: "#bc3d0c", 800: "#953112", 900: "#782b12" },
      },
      fontFamily: { sans: ["var(--font-sans)", "system-ui", "sans-serif"] },
      boxShadow: { card: "0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)" },
    },
  },
  plugins: [],
} satisfies Config;
