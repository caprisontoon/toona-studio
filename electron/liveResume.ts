// 튕긴 뒤 방송 이어가기 (프리즘 라이브의 송출 재개를 옮김, docs/studio/프리즘라이브-분석.md §2).
// - 방송을 시작하면 송출 정보(서버·키·함께 송출 대상·시작 시각)를 윈도우 보안 저장소(safeStorage)로 암호화해 둔다.
//   키가 들어 있으므로 streamKey.ts와 같은 규칙: 암호화를 쓸 수 없으면 저장하지 않고, 키는 화면으로 돌려주지 않으며 기록에 남기지 않는다.
// - 방송이 정상으로 끝나면(종료·연결 실패·프로그램 정상 종료·윈도우 종료) 지운다.
//   엔진이 멈춰 끊긴 경우와 프로그램이 갑자기 꺼진 경우에만 남아, 다음에 엔진이 준비되면 "방송을 이어갈까요?"를 묻는다.
// - 치어로 보낸 곳은 키 없이 저장하고, 이어갈 때 치어 계정에서 다시 받는다 (main.ts withoutChearKeys).
// - 너무 오래된 것(12시간)은 묻지 않고 지운다.
import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { StreamStart } from '../src/studio/engineSpec';

export interface ResumeState {
  startedAt: number;
  opts: StreamStart;
}

/** 화면에 보내는 요약 (키·서버 주소는 넣지 않는다) */
export interface ResumeInfo {
  startedAt: number;
  targets: { id: string; canvas: 'horizontal' | 'vertical' }[];
}

export const RESUME_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const FILE = 'live-resume.bin';

export class LiveResumeStore {
  constructor(
    private readonly dir: () => string,
    /** 이 PC에서 암호화 저장을 쓸 수 있는지 (StreamKeyStore.available과 같은 판단) */
    private readonly available: () => boolean,
  ) {}

  private file() {
    return path.join(this.dir(), FILE);
  }

  save(state: ResumeState): boolean {
    if (!this.available()) return false;
    try {
      fs.writeFileSync(this.file(), safeStorage.encryptString(JSON.stringify(state)), { mode: 0o600 });
      return true;
    } catch {
      return false;
    }
  }

  clear() {
    try {
      fs.rmSync(this.file(), { force: true });
    } catch {
      /* 없으면 그만 */
    }
  }

  /** 저장된 송출 정보 (없거나 풀 수 없거나 오래됐으면 null). 메인 프로세스 안에서만 쓴다 */
  load(now = Date.now()): ResumeState | null {
    try {
      if (!fs.existsSync(this.file())) return null;
      if (!this.available()) return null;
      const v = JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file()))) as Partial<ResumeState>;
      const o = v.opts as Partial<StreamStart> | undefined;
      const ok = typeof v.startedAt === 'number' && o && typeof o.server === 'string' && typeof o.key === 'string' && (o.chear || o.key.length >= 8) && typeof o.bitrate === 'number';
      if (!ok || now - v.startedAt! > RESUME_MAX_AGE_MS || v.startedAt! > now + 60_000) {
        this.clear();
        return null;
      }
      return { startedAt: v.startedAt!, opts: { ...(o as StreamStart), targets: Array.isArray(o.targets) ? o.targets : [] } };
    } catch {
      // 다른 계정·PC에서 옮겨 왔거나 깨진 파일
      this.clear();
      return null;
    }
  }

  info(now = Date.now()): ResumeInfo | null {
    const s = this.load(now);
    if (!s) return null;
    return { startedAt: s.startedAt, targets: (s.opts.targets ?? []).map((t) => ({ id: t.id, canvas: t.canvas === 'vertical' ? 'vertical' : 'horizontal' })) };
  }
}
