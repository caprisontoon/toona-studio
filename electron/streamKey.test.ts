import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// safeStorage 흉내: 암호화 가능 여부를 바꿀 수 있고, "암호화"는 뒤집기 + 표시로 한다
const fake = vi.hoisted(() => ({ available: true }));
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => fake.available,
    encryptString: (s: string) => Buffer.from('ENC:' + [...s].reverse().join('')),
    decryptString: (b: Buffer) => {
      const t = b.toString();
      if (!t.startsWith('ENC:')) throw new Error('풀 수 없음');
      return [...t.slice(4)].reverse().join('');
    },
  },
}));

const { StreamKeyStore } = await import('./streamKey');

describe('스트림 키 기억하기', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    fake.available = true;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-'));
    file = path.join(dir, 'stream-key.bin');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('암호화해서 저장하고 다시 꺼낸다 (파일에 키가 그대로 남지 않는다)', () => {
    const s = new StreamKeyStore(() => dir);
    expect(s.status()).toEqual({ saved: false, available: true });
    expect(s.save('  abcd-efgh-ijkl  ')).toEqual({ ok: true });
    expect(fs.readFileSync(file, 'utf8')).not.toContain('abcd-efgh-ijkl');
    expect(s.load()).toBe('abcd-efgh-ijkl');
    expect(s.status().saved).toBe(true);
  });

  it('지우면 없다', () => {
    const s = new StreamKeyStore(() => dir);
    s.save('abcd-efgh-ijkl');
    s.clear();
    expect(s.load()).toBe('');
    expect(fs.existsSync(file)).toBe(false);
  });

  it('암호화를 못 쓰는 PC면 저장하지 않는다 (평문으로 남기지 않음)', () => {
    fake.available = false;
    const s = new StreamKeyStore(() => dir);
    expect(s.save('abcd-efgh-ijkl').ok).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('함께 송출 대상마다 따로 저장하고, 이상한 id는 거절한다', () => {
    const s = new StreamKeyStore(() => dir);
    s.save('main-key-0000');
    expect(s.save('target-key-1111', 't1').ok).toBe(true);
    expect(s.load('t1')).toBe('target-key-1111');
    expect(s.load()).toBe('main-key-0000');
    expect(fs.existsSync(path.join(dir, 'stream-key-t1.bin'))).toBe(true);
    expect(s.save('target-key-1111', '../x').ok).toBe(false);
    expect(s.load('../stream-key')).toBe('');
    s.clear('t1');
    expect(s.status('t1').saved).toBe(false);
    expect(s.status().saved).toBe(true);
  });

  it('너무 짧은 키, 풀 수 없는 파일', () => {
    const s = new StreamKeyStore(() => dir);
    expect(s.save('abc').ok).toBe(false);
    fs.writeFileSync(file, 'garbage');
    expect(s.load()).toBe('');
  });
});
