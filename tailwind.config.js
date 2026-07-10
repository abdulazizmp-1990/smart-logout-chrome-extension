/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./popup/popup.html",
    "./popup/popup.js",
    "./options/options.html",
    "./options/options.js",
    "./content/widget.js"
  ],
  darkMode: 'class', // support class-based dark mode
  theme: {
    extend: {
      colors: {
        gray: {
          850: '#1f293d',
          900: '#111827'
        }
      }
    },
  },
  plugins: [],
}
