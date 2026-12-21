/**
 * server.js — Локальный HTTP-сервер + встроенный CORS-прокси (/api/proxy)
 * Работает на стандартных модулях Node.js, без npm install.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const ROOT_DIR = __dirname;
const START_PORT = Number(process.env.PORT) || 8080;
const MAX_PORT = START_PORT + 20;
const PROXY_TIMEOUT_MS = 18000;

const ALLOWED_PROXY_HOSTS = new Set([
  'vireonix.ai',
  'api.vireonix.ai',
  'api.proxyapi.ru',
  'api.groq.com',
  'integrate.api.nvidia.com',
  'api.deepseek.com',
  'openrouter.ai',
  '127.0.0.1',
  'localhost',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function openBrowser(url) {
  const cmd =
    process.platform === 'win32'
      ? `start "" "${url}"`
      : process.platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;

  exec(cmd, () => {});
}

function sendJson(res, statusCode, payload) {
  if (res.headersSent) return;
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function handleApiProxy(req, res) {
  let rawBody = '';
  req.on('data', (chunk) => {
    rawBody += chunk;
    if (rawBody.length > 2 * 1024 * 1024) {
      req.destroy();
    }
  });

  req.on('end', () => {
    let parsed;
    try {
      parsed = JSON.parse(rawBody || '{}');
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON body' });
      return;
    }

    let targetUrl;
    try {
      targetUrl = new URL(parsed.endpoint);
    } catch {
      sendJson(res, 400, { error: 'Invalid target endpoint URL' });
      return;
    }

    if (!ALLOWED_PROXY_HOSTS.has(targetUrl.hostname)) {
      sendJson(res, 403, { error: `Host not allowed: ${targetUrl.hostname}` });
      return;
    }

    const upstreamPayload = JSON.stringify(parsed.body || {});
    const isHttps = targetUrl.protocol === 'https:';
    const transport = isHttps ? https : http;

    const outgoingHeaders = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(upstreamPayload),
      'User-Agent': 'AI-Job-Analyzer/1.0',
    };

    if (parsed.headers && typeof parsed.headers.Authorization === 'string') {
      outgoingHeaders.Authorization = parsed.headers.Authorization;
    }

    const proxyReq = transport.request(
      {
        hostname: targetUrl.hostname,
        port: targetUrl.port || (isHttps ? 443 : 80),
        path: targetUrl.pathname + targetUrl.search,
        method: 'POST',
        headers: outgoingHeaders,
        timeout: PROXY_TIMEOUT_MS,
      },
      (proxyRes) => {
        const chunks = [];
        proxyRes.on('data', (c) => chunks.push(c));
        proxyRes.on('end', () => {
          const responseBuffer = Buffer.concat(chunks);
          if (res.headersSent) return;
          res.writeHead(proxyRes.statusCode || 502, {
            'Content-Type':
              proxyRes.headers['content-type'] || 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(responseBuffer);
        });
      }
    );

    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      sendJson(res, 504, { error: 'Upstream LLM API timeout' });
    });

    proxyReq.on('error', (err) => {
      sendJson(res, 502, { error: `Upstream network error: ${err.message}` });
    });

    proxyReq.write(upstreamPayload);
    proxyReq.end();
  });
}

function createStaticServer() {
  return http.createServer((req, res) => {
    const rawUrl = (req.url || '/').split('?')[0];

    // Встроенный прокси для обхода CORS при обращении к внешним LLM API
    if (req.method === 'POST' && rawUrl === '/api/proxy') {
      handleApiProxy(req, res);
      return;
    }

    // Не шумим 404 на favicon.ico
    if (rawUrl === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(rawUrl);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('400 Bad Request');
      return;
    }

    const relativePath = decodedPath === '/' ? '/index.html' : decodedPath;
    const safePath = path.normalize(relativePath).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(ROOT_DIR, safePath);

    if (!fullPath.startsWith(ROOT_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('403 Forbidden');
      return;
    }

    fs.stat(fullPath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      });

      const stream = fs.createReadStream(fullPath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('500 Internal Server Error');
      });
      stream.pipe(res);
    });
  });
}

function startServer(port) {
  const server = createStaticServer();

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && port < MAX_PORT) {
      console.log(`Порт ${port} занят, пробуем порт ${port + 1}...`);
      startServer(port + 1);
      return;
    }
    console.error('Ошибка запуска локального сервера:', err.message);
    process.exit(1);
  });

  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}`;
    console.log('====================================================');
    console.log('  ИИ-анализатор профессий — локальный сервер запущен');
    console.log(`  Адрес в браузере: ${url}`);
    console.log('  Режим: Vireonix AI (без ключа) + авто-офлайн резерв');
    console.log('  Для остановки нажмите Ctrl + C или закройте окно');
    console.log('====================================================');
    openBrowser(url);
  });
}

startServer(START_PORT);
