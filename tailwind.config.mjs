/** @type {import('tailwindcss').Config} */

export default {
  content: ['./src/**/*.{mjs,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        'squid-blue': '#0071e3',
        'squid-dark': '#111827',
        'squid-green': '#059669',
        'squid-sidebar': '#f8f9fb',
        'squid-canvas': '#f7f8fa',
        'squid-shell': '#f2f4f7',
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
