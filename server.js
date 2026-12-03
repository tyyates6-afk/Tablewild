import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const host = '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/home.css': ['home.css', 'text/css; charset=utf-8'],
  '/src/app.js': ['src/app.js', 'text/javascript; charset=utf-8'],
  '/src/live.js': ['src/live.js', 'text/javascript; charset=utf-8'],
  '/src/home.js': ['src/home.js', 'text/javascript; charset=utf-8'],
  '/src/board.js': ['src/board.js', 'text/javascript; charset=utf-8'],
  '/src/dice.js': ['src/dice.js', 'text/javascript; charset=utf-8'],
  '/src/handout-data.js': ['src/handout-data.js', 'text/javascript; charset=utf-8'],
  '/src/handouts.js': ['src/handouts.js', 'text/javascript; charset=utf-8'],
  '/src/storage.js': ['src/storage.js', 'text/javascript; charset=utf-8'],
  '/assets/ashenwatch.webp': ['assets/ashenwatch.webp', 'image/webp'],
};

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const route = request.url.split('?', 1)[0];
  if (!Object.hasOwn(files, route)) {
    response.writeHead(404).end();
    return;
  }
  const [file, contentType] = files[route];
  try {
    const content = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      'Cache-Control': 'no-cache',
      'Content-Type': contentType,
      'Content-Length': content.length,
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(500).end('The tabletop file could not be read.');
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. Set PORT and start the tabletop again.`
    : error.message);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  console.log(`Tablewild is running at http://${host}:${server.address().port}/`);
});
