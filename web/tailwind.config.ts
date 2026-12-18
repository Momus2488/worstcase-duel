import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        arena: {
          bg: "#0A0D12",
          surface: "#11161F",
          elevated: "#161D29",
          border: "#1A222E",
          borderStrong: "#2A3546",
          red: "#F43F5E",
          blue: "#38BDF8",
          emerald: "#10B981",
          amber: "#F59E0B",
        },
      },
    },
  },
  plugins: [],
};

export default config;
