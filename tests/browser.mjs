import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const frontend = fileURLToPath(new URL('../frontend/', import.meta.url));
const frontendRequire = createRequire(new URL('../frontend/package.json', import.meta.url));

export async function openBrowser(backendUrl, { production = false, speechFile } = {}) {
  // Resolve Tailwind's content patterns the same way as npm run dev.
  process.chdir(frontend);
  const { createServer, build, preview } = await import(pathToFileURL(frontendRequire.resolve('vite')));
  const options = { root: frontend, logLevel: 'error', define: { 'import.meta.env.VITE_SOCKET_URL': '""' } };
  const local = {
    host: '127.0.0.1', port: 0,
    proxy: { '/socket.io': { target: backendUrl ?? 'http://127.0.0.1:3001', ws: true } },
  };
  // Exercise the built chunks, but point the socket at a disposable local server.
  if (production) {
    // Load the same response policy shipped by both Nginx configurations.
    const policy = readFileSync(new URL('../docker/nginx/security-headers.inc', import.meta.url), 'utf8');
    local.headers = Object.fromEntries(Array.from(policy.matchAll(/^add_header (\S+) "(.+)" always;/gm),
      ([, name, value]) => [name, value]));
    options.build = { outDir: 'node_modules/.cache/test-preview' };
    await build(options);
  }
  const server = production ? await preview({ ...options, preview: local })
    : await createServer({ ...options, server: { ...local, hmr: false } });
  try {
    if (!production) await server.listen();
    const origin = new URL(server.resolvedUrls.local[0]).origin;
    const executablePath = [
      process.env.CHROME_PATH,
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/chromium',
      '/usr/bin/google-chrome',
    ].find(path => path && existsSync(path));
    const browser = await chromium.launch({
      executablePath, headless: true, timeout: 15000,
      args: [
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
        ...(speechFile ? ['--use-file-for-fake-audio-capture=' + speechFile] : []),
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        '--allow-loopback-in-peer-connection',
        '--mute-audio', '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      ],
    });
    return {
      origin, browser,
      async close() {
        await Promise.all(browser.contexts().map(context => context.close()));
        await browser.close();
        server.httpServer.closeAllConnections?.();
        await server.close();
      },
    };
  } catch (error) {
    await server.close();
    throw error;
  }
}
