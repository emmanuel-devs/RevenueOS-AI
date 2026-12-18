import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#f6f7f9",
        ink: "#101828",
        muted: "#667085",
        line: "#eaecf0",
        brand: {
          DEFAULT: "#635bff",
          dark: "#5148e5",
          soft: "#efeeff",
        },
      },
      boxShadow: {
        panel: "0 1px 3px rgba(16, 24, 40, 0.05), 0 1px 2px rgba(16, 24, 40, 0.03)",
      },
    },
  },
  plugins: [],
};

export default config;
