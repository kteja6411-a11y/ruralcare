import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        rc: {
          teal: '#0B6B5D',
          'teal-hover': '#09584C',
          'teal-soft': '#EAF3F1',
          'teal-border': '#CBE0DC',
          bg: '#F6FAF9',
          text: '#10231F',
          muted: '#4B635E',
          border: '#DCE6E3',
          amber: '#FDF0D5',
          'amber-border': '#E5C98B',
          emergency: '#B3261E',
          'emergency-hover': '#931E17',
          'emergency-soft': '#FDECEC'
        }
      },
      fontFamily: {
        sans: [
          '"Noto Sans"',
          '"Noto Sans Devanagari"',
          '"Noto Sans Telugu"',
          '"Noto Sans Tamil"',
          '"Noto Sans Malayalam"',
          '"Noto Sans Kannada"',
          'system-ui',
          'sans-serif'
        ]
      }
    }
  },
  plugins: []
};

export default config;
