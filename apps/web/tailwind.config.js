/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ceps: {
          bg: '#070B14',
          surface: '#0F172A',
          card: '#111827',
          cyan: '#0EA5E9',
          orange: '#F2620F',
        },
      },
    },
  },
  plugins: [],
}
