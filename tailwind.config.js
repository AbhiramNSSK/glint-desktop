/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', 'ui-monospace', 'monospace'],
      },
      colors: {
        parchment: '#faf8f3',
        ink: '#111625',
        glintBlue: '#2563eb',
        glintAmber: '#b46b15',
        glintGold: '#d97706',
        glintTeal: '#0d9488',
        glintEmerald: '#059669',
      },
      borderRadius: {
        card: '18px',
      },
    },
  },
  plugins: [],
};
