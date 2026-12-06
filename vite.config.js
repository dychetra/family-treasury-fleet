import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// When this version was built, in Phnom Penh time, e.g. "06-Dec-2026 14:20".
// Shown at the bottom of More, so anyone can see which version a phone runs.
const stamp = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Phnom_Penh', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  .format(new Date()).replace(/ (\w{3}) (\d{4}),? /, '-$1-$2 ');

export default defineConfig({
  define: { 'import.meta.env.VITE_BUILD_STAMP': JSON.stringify(stamp) },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // Firestore pulls in a 146 KB regex engine used only by "pipeline"
      // queries, which this app never runs — use a small stand-in instead.
      // (src/lib/re2js-stub.js explains; remove this line if pipelines are ever used.)
      re2js: fileURLToPath(new URL('./src/lib/re2js-stub.js', import.meta.url))
    }
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries that rarely change go in their own files, so after an
        // app update phones re-download only the app's own (small) code.
        advancedChunks: {
          groups: [
            // Firebase, except phone notifications (messaging), which load only
            // when someone uses them (lib/push.js imports them on demand).
            { name: 'firebase', test: /node_modules[\\/](@firebase[\\/](?!messaging|installations)|firebase[\\/](?!messaging))/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }
          ]
        }
      }
    }
  }
});
