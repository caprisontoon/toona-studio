// 위젯 화면 서버: OBS 브라우저 소스가 투네이션 위젯·텍스트를 그릴 수 있게 이 PC 안(127.0.0.1)에서만 연다.
// - http: 앱 화면 파일(dist/)을 그대로 준다. 브라우저 소스 주소는 …/index.html?ws=<포트>#/overlay?source=<소스 id>
// - 웹소켓(/overlay-ws): 화면(편집기)이 보내는 위젯 데이터(후원·채팅·위젯 설정·소스 옵션)를 위젯 화면들에 나눠 준다.
// 미리보기와 같은 React 위젯을 쓰므로 미리보기와 방송 모양이 같다.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

export class OverlayServer {
  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private last = '';
  port = 0;

  constructor(private readonly distDir: string) {}

  /** 서버를 열고 포트를 돌려준다 */
  start(): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.serve(req, res));
      this.wss = new WebSocketServer({ server, path: '/overlay-ws', verifyClient: ({ req }: { req: http.IncomingMessage }) => this.hostOk(req) && this.originOk(req) });
      this.wss.on('connection', (ws: WebSocket) => {
        // 위젯 화면 쪽 소켓 오류가 메인 프로세스 오류로 번지지 않게
        ws.on('error', () => ws.terminate());
        if (this.last) ws.send(this.last);
      });
      this.wss.on('error', () => undefined);
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        this.server = server;
        resolve(this.port);
      });
    });
  }

  /** 브라우저 소스 주소 앞부분. 개발 실행이면 vite 서버 화면을 쓰고 웹소켓만 이 서버로 */
  base(devUrl?: string) {
    return devUrl ? `${devUrl.replace(/\/$/, '')}/?ws=${this.port}` : `http://127.0.0.1:${this.port}/index.html?ws=${this.port}`;
  }

  /** 위젯 데이터 전달 (화면 → 위젯 화면들) */
  publish(state: unknown) {
    this.last = JSON.stringify(state);
    for (const c of this.wss?.clients ?? []) if (c.readyState === 1) c.send(this.last);
  }

  /** 웹소켓은 우리가 준 위젯 화면(같은 주소)에서만 받는다: 이 PC 브라우저의 다른 웹페이지가 후원·채팅을 엿듣지 못하게 */
  private originOk(req: http.IncomingMessage) {
    const origin = req.headers.origin;
    if (!origin) return true; // 브라우저가 아닌 접속 (이 PC 안의 프로그램)
    return origin === `http://127.0.0.1:${this.port}` || origin === `http://localhost:${this.port}`;
  }

  /** DNS 리바인딩 방지: 127.0.0.1/localhost 주소로 온 요청만 받는다 */
  private hostOk(req: http.IncomingMessage) {
    const host = req.headers.host ?? '';
    return host === `127.0.0.1:${this.port}` || host === `localhost:${this.port}`;
  }

  private serve(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!this.hostOk(req) || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(403).end();
      return;
    }
    let rel: string;
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const file = path.normalize(path.join(this.distDir, rel));
    if (!file.startsWith(path.normalize(this.distDir + path.sep))) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  }

  stop() {
    this.wss?.close();
    this.server?.close();
  }
}
