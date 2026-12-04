// Electron 메인/프리로드를 CommonJS 단일 파일로 번들한다 (sandbox 프리로드는 단일 CJS여야 한다).
import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'], sourcemap: true, logLevel: 'info' };

await Promise.all([
  build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.cjs' }),
  build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs' }),
  // 방송 엔진 전용 프로세스 (utilityProcess)
  build({ ...common, entryPoints: ['electron/engineHost.ts'], outfile: 'dist-electron/engine-host.cjs' }),
  // 방송 엔진 자동 시험 (윈도우 CI 전용, 설치 파일에는 넣지 않음)
  // 화면 코드(목업 데이터·위젯 설정)를 같이 쓰므로 vite의 import.meta.env를 빈 값으로 채운다
  build({ ...common, entryPoints: ['scripts/engine-smoke.ts'], outfile: 'dist-electron/engine-smoke.cjs', define: { 'import.meta.env': '{}' } }),
]);
