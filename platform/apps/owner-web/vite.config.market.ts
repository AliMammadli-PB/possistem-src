import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * styles.css hardcodes the restaurant portal's font paths (/pos/app/fonts/...).
 * Rewriting them here keeps that file untouched for the /pos/app build while the
 * market bundle still resolves its own copy under public-market/fonts.
 */
const corek = process.env.POS_MOBILE_EDITION === 'corek';
const base = corek ? '/corekpos/mobil/' : '/marketpos/';

function rewriteFontBase(): Plugin {
  return {
    name: 'marketpos-font-base',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue;
        const css = typeof asset.source === 'string' ? asset.source : asset.source.toString();
        asset.source = css.replaceAll('/pos/app/fonts/', base + 'fonts/');
      }
    },
  };
}

/** Market POS owner panel at https://possistem.az/marketpos/ */
export default defineConfig({
  plugins: [react(), rewriteFontBase(), {
    name: 'owner-edition',
    transformIndexHtml(html) {
      return corek ? html.replace('/marketpos/manifest.webmanifest',base+'corek-manifest.webmanifest').replace('/marketpos/apple-touch-icon.png',base+'corek-icon-192.png').replace('/marketpos/icon-192.png',base+'corek-icon-192.png').replaceAll('/marketpos/',base).replaceAll('Market POS','Çörək POS') : html;
    },
  }],
  base,
  publicDir: 'public-market',
  server: {
    port: 5176,
    proxy: {
      '/pos/api': {
        target: 'http://127.0.0.1:3210',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: corek ? 'dist-corek-mobil' : 'dist-market',
    emptyOutDir: true,
    rollupOptions: {
      input: 'market.html',
    },
  },
});
