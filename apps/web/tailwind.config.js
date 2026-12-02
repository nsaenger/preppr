/** Colors come from CSS variables in src/styles.css (single source of truth). */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{html,ts}'],
  theme: {
    borderRadius: { none: '0' },
    extend: {
      colors: {
        bg: 'var(--pr-bg)',
        surface: 'var(--pr-surface)',
        'surface-2': 'var(--pr-surface-2)',
        line: 'var(--pr-line)',
        accent: 'var(--pr-accent)',
        ink: 'var(--pr-ink)',
        dim: 'var(--pr-dim)',
      },
      fontFamily: {
        display: ['"Chakra Petch"', 'sans-serif'],
        mono: ['"Share Tech Mono"', 'monospace'],
      },
    },
  },
};
