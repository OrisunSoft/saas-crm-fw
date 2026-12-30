/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Every page uses "slate", so these metal grays set the look of the whole app.
        slate: {
          50: '#f5f5f7',
          100: '#ededf0',
          200: '#dcdce0',
          300: '#c5c5ca',
          400: '#86868b',
          500: '#6a6a6f',
          600: '#515154',
          700: '#3a3a3c',
          800: '#2c2c2e',
          900: '#1d1d1f',
        },
      },
      fontFamily: {
        sans: [
          '"Inter"',
          '"Noto Sans Devanagari"',
          '"Noto Sans Gujarati"',
          '-apple-system',
          'BlinkMacSystemFont',
          'system-ui',
          'sans-serif',
        ],
        display: [
          '"Plus Jakarta Sans"',
          '"Inter"',
          '"Noto Sans Devanagari"',
          '"Noto Sans Gujarati"',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      fontSize: { '2xs': ['0.6875rem', '1rem'], xs: ['0.8125rem', '1.125rem'] },
      borderRadius: { md: '0.5rem', lg: '0.75rem', xl: '1.125rem', '2xl': '1.5rem' },
    },
  },
  plugins: [],
};
