import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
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
