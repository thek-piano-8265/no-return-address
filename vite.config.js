import { defineConfig } from 'vite';

// The RPC and sponsor hosts are missing from connect-src on purpose: a direct call to them cannot leave the page.
const policy = (echo) => [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  `connect-src 'self' wss: https://validator.nymtech.net${echo ? ' https://api.ipify.org https://bsc-testnet-rpc.publicnode.com' : ''}`,
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: './',
  build: {
    target: 'es2022', modulePreload: false, chunkSizeWarningLimit: 30_000, assetsInlineLimit: 0,
    rollupOptions: { input: { index: 'index.html', proof: 'proof.html' } },
  },
  plugins: [{
    name: 'page-policy', apply: 'build',
    transformIndexHtml: (html, ctx) => html.replace('<!--policy-->', `<meta http-equiv="Content-Security-Policy" content="${policy(ctx.path.includes('proof'))}">`),
  }],
});
