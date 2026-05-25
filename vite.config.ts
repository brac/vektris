import { defineConfig, type Plugin } from 'vite';
import { appendFileSync, writeFileSync } from 'node:fs';

const LOG_FILE = 'vektris-session.log';

// Dev-only: receives batched log lines from the browser and writes them to a
// file so they can be inspected directly (no console copy-paste). `reset`
// truncates at the start of each browser session.
function vektrisLogPlugin(): Plugin {
  return {
    name: 'vektris-log',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__vektris_log', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(body || '{}') as { reset?: boolean; lines?: string[] };
            const text = (payload.lines ?? []).join('\n');
            if (payload.reset) {
              writeFileSync(LOG_FILE, text ? `${text}\n` : '');
            } else if (text) {
              appendFileSync(LOG_FILE, `${text}\n`);
            }
            res.statusCode = 204;
            res.end();
          } catch {
            res.statusCode = 400;
            res.end();
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [vektrisLogPlugin()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
