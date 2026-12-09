// 스트림 키 기억하기: 윈도우 보안 저장소(DPAPI, Electron safeStorage)로 암호화해 이 PC의 사용자 폴더에만 둔다.
// - 암호화를 쓸 수 없는 PC면 저장하지 않는다 (평문·base64로 남기지 않음).
// - 키는 화면(렌더러)으로 돌려주지 않는다. 화면은 "저장됨" 여부만 알고, 송출할 때 메인 프로세스가 꺼내 엔진에 넘긴다.
// - 키를 기록·오류 문구에 남기지 않는다.
import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export interface StreamKeyStatus {
  /** 저장된 키가 있음 */
  saved: boolean;
  /** 이 PC에서 암호화 저장을 쓸 수 있음 */
  available: boolean;
}

/** 함께 송출 대상 id (파일 이름에 쓰므로 글자·숫자만) */
const validId = (id?: string) => !id || /^[a-z0-9-]{1,40}$/i.test(id);

export class StreamKeyStore {
  /** dir: 저장 폴더. 기본 송출 키는 stream-key.bin, 함께 송출 대상은 stream-key-<id>.bin */
  constructor(private readonly dir: () => string) {}

  private file(id?: string) {
    return path.join(this.dir(), id ? `stream-key-${id}.bin` : 'stream-key.bin');
  }

  available() {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      // 리눅스에서 키링이 없으면 고정 키로 "암호화"한다(basic_text) → 사실상 평문이라 쓰지 않는다
      if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text') return false;
      return true;
    } catch {
      return false;
    }
  }

  status(id?: string): StreamKeyStatus {
    return { saved: validId(id) && !!this.load(id), available: this.available() };
  }

  save(key: string, id?: string): { ok: true } | { ok: false; error: string } {
    if (!validId(id)) return { ok: false, error: '잘못된 송출 대상이에요.' };
    const k = typeof key === 'string' ? key.trim() : '';
    // 함께 송출 대상은 SRT 스트림 ID·WHIP 토큰처럼 짧은 값도 있다
    if (k.length < (id ? 1 : 8)) return { ok: false, error: '스트림 키가 너무 짧아요.' };
    if (!this.available()) return { ok: false, error: '이 PC에서는 암호화 저장을 쓸 수 없어 스트림 키를 기억하지 않아요.' };
    try {
      fs.writeFileSync(this.file(id), safeStorage.encryptString(k), { mode: 0o600 });
      return { ok: true };
    } catch {
      return { ok: false, error: '스트림 키를 저장하지 못했어요.' };
    }
  }

  clear(id?: string) {
    if (!validId(id)) return;
    try {
      fs.rmSync(this.file(id), { force: true });
    } catch {
      /* 없으면 그만 */
    }
  }

  /** 저장된 키 (없거나 풀 수 없으면 빈 문자열). 메인 프로세스 안에서만 쓴다 */
  load(id?: string): string {
    if (!validId(id)) return '';
    try {
      if (!this.available() || !fs.existsSync(this.file(id))) return '';
      return safeStorage.decryptString(fs.readFileSync(this.file(id)));
    } catch {
      // 다른 윈도우 계정·PC에서 옮겨 온 파일 등 풀 수 없는 경우
      return '';
    }
  }
}
