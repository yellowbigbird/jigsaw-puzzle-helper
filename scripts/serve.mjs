import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../web/', import.meta.url));
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const explicitPort = process.env.PORT !== undefined;
let port = Number(process.env.PORT ?? 4173);
let retries = 0;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT 必须是 1 到 65535 之间的整数。');
  process.exit(1);
}
const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname), filename = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!filename.startsWith(root)) { response.writeHead(403); response.end(); return; }
    const content = await readFile(filename); response.writeHead(200, { 'Content-Type': `${mime[path.extname(filename)] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-store' }); response.end(content);
  } catch { response.writeHead(404); response.end('Not found'); }
});
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && !explicitPort && retries < 20 && port < 65535) {
    console.log(`端口 ${port} 已被占用，尝试 ${port + 1}…`);
    port++;
    retries++;
    server.listen(port, '127.0.0.1');
    return;
  }
  console.error(error.code === 'EADDRINUSE'
    ? `端口 ${port} 已被占用。请停止已有预览，或使用 PORT=${port < 65535 ? port + 1 : 4173} npm start 指定其他端口。`
    : `预览启动失败：${error.message}`);
  process.exitCode = 1;
});
server.on('listening', () => console.log('拼图有方 preview: http://127.0.0.1:' + server.address().port));
server.listen(port, '127.0.0.1');
