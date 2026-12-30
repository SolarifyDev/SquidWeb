import palette from 'tailwindcss/colors'

// Every colour family the app uses, as `rgb(var(--c-slate-500, <light value>) / <alpha>)`. Light mode sets no variables and gets
// Tailwind's own values; dark-theme.css re-points a whole ramp at once, so hover:, placeholder: and /opacity variants follow.
const THEMED_FAMILIES = ['slate', 'gray', 'blue', 'sky', 'emerald', 'green', 'amber', 'orange', 'red', 'rose', 'purple']

const channels = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)).join(' ')
const themed = (name, hex) => `rgb(var(--c-${name}, ${channels(hex)}) / <alpha-value>)`
const themedFamily = (family) => Object.fromEntries(Object.entries(palette[family]).map(([step, hex]) => [step, themed(`${family}-${step}`, hex)]))

/** @type {import('tailwindcss').Config} */

export default {
  content: ['./src/**/*.{mjs,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(THEMED_FAMILIES.map((family) => [family, themedFamily(family)])),
        // Only ever used translucent (hairlines, hover washes), so dark mode turns it into a light veil.
        black: themed('veil', '#000000'),
        'squid-blue': themed('squid-blue', '#0071e3'),
        'squid-dark': '#111827',
        'squid-green': '#059669',
        'squid-sidebar': '#f8f9fb',
        'squid-canvas': '#f7f8fa',
        'squid-shell': '#f2f4f7',
      },
      // Solid fills carry white text, so in dark mode they stay deeper than the same colour used for text.
      backgroundColor: {
        'squid-blue': themed('squid-blue-fill', '#0071e3'),
        'rose-600': themed('rose-fill', palette.rose[600]),
      },
      fontFamily: {
        sans: ['Geist', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['Geist Mono', 'SF Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,23,42,0.03), 0 4px 12px -2px rgba(15,23,42,0.04)',
        'card-hover': '0 1px 2px rgba(15,23,42,0.04), 0 10px 26px -6px rgba(15,23,42,0.08)',
        popover: '0 0 0 1px rgba(15,23,42,0.06), 0 14px 36px -6px rgba(15,23,42,0.14), 0 4px 10px -2px rgba(15,23,42,0.06)',
      },
      keyframes: {
        'fade-in': { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        'slide-up': { '0%': { opacity: '0', transform: 'translateY(8px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        pop: { '0%': { transform: 'scale(0.7)', opacity: '0' }, '60%': { transform: 'scale(1.06)' }, '100%': { transform: 'scale(1)', opacity: '1' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'pulse-ring': { '0%': { transform: 'scale(1)', opacity: '0.5' }, '100%': { transform: 'scale(1.8)', opacity: '0' } },
        indeterminate: { '0%': { left: '-45%' }, '100%': { left: '100%' } },
        'step-enter': { '0%': { opacity: '0', transform: 'translateY(6px)' }, '100%': { opacity: '1', transform: 'none' } },
      },
      animation: {
        'fade-in': 'fade-in 0.4s ease both',
        'slide-up': 'slide-up 0.5s cubic-bezier(0.2,0.7,0.2,1) both',
        pop: 'pop 0.42s cubic-bezier(0.2,0.8,0.2,1.2) both',
        shimmer: 'shimmer 1.5s infinite',
        'pulse-ring': 'pulse-ring 1.5s ease-out infinite',
        indeterminate: 'indeterminate 1.1s ease-in-out infinite',
        'step-enter': 'step-enter 0.22s cubic-bezier(0.2,0.7,0.2,1) backwards',
      },
    }
  },
  plugins: []
}
