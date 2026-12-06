import fs from 'node:fs';
import path from 'node:path';

const distIndex = path.resolve(process.cwd(), 'dist', 'index.html');
if (!fs.existsSync(distIndex)) {
  throw new Error(`Missing exported web HTML at ${distIndex}`);
}

let html = fs.readFileSync(distIndex, 'utf8');

const headTags = `
    <meta name="theme-color" content="#0B0B0D" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="HerWay" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
    <style>
      html, body, #root {
        background-color: #0B0B0D;
        overscroll-behavior-y: contain;
        -webkit-tap-highlight-color: transparent;
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
      }
      * {
        scroll-behavior: smooth;
      }
    </style>`;

const swScript = `
    <script>
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
        window.addEventListener('load', function () {
          navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
        });
      }
    </script>`;

if (!html.includes('rel="manifest"')) {
  html = html.replace('</head>', `${headTags}\n  </head>`);
}
if (!html.includes("serviceWorker.register('/sw.js'")) {
  html = html.replace('</body>', `${swScript}\n  </body>`);
}

fs.writeFileSync(distIndex, html, 'utf8');
console.log('Injected PWA manifest, icons, and service worker into dist/index.html');
