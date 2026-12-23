import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// safeStorage 흉내 (streamKey.test.ts와 같음)
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from('ENC:' + Buffer.from(s).toString('base64')),
    decryptString: (b: Buffer) => {
      const t = b.toString();
      if (!t.startsWith('ENC:')) throw new Error('풀 수 없음');
      return Buffer.from(t.slice(4), 'base64').toString();
    },
  },
}));

const { LiveResumeStore, RESUME_MAX_AGE_MS } = await import('./liveResume');

const KEY = 'live_abcdefgh1234';
const opts = { server: 'rtmp://example.test/live', key: KEY, encoder: 'auto' as const, bitrate: 6000, targets: [{ id: 't1', name: '세로', server: 'rtmp://v.test/live', key: 'vkey_12345678', canvas: 'vertical' as const }] };

describe('튕긴 뒤 방송 이어가기 저장', () => {
  let dir: string;
  let available = true;
  const store = () => new LiveResumeStore(() => dir, () => available);
  beforeEach(() => {
    available = true;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('암호화해서 저장하고, 키는 파일에 그대로 남지 않는다', () => {
    expect(store().save({ startedAt: 1000, opts })).toBe(true);
    const raw = fs.readFileSync(path.join(dir, 'live-resume.bin')).toString();
    expect(raw).not.toContain(KEY);
    expect(store().load(2000)?.opts.key).toBe(KEY);
  });

  it('치어로 보낸 방송은 키 없이 저장해도 이어갈 수 있다 (키는 이어갈 때 다시 받는다)', () => {
    store().save({ startedAt: 1000, opts: { ...opts, chear: true, server: '', key: '' } });
    expect(store().load(2000)?.opts.chear).toBe(true);
    store().save({ startedAt: 1000, opts: { ...opts, key: '' } });
    expect(store().load(2000)).toBeNull();
  });

  it('화면에 보내는 요약에는 키·서버 주소가 없다', () => {
    store().save({ startedAt: 1000, opts });
    const info = store().info(2000)!;
    expect(info).toEqual({ startedAt: 1000, targets: [{ id: 't1', canvas: 'vertical' }] });
    expect(JSON.stringify(info)).not.toContain('rtmp');
  });

  it('암호화를 쓸 수 없으면 저장하지 않는다', () => {
    available = false;
    expect(store().save({ startedAt: 1000, opts })).toBe(false);
    expect(fs.existsSync(path.join(dir, 'live-resume.bin'))).toBe(false);
  });

  it('12시간 넘게 지났거나 깨진 파일은 지운다', () => {
    store().save({ startedAt: 1000, opts });
    expect(store().load(1000 + RESUME_MAX_AGE_MS + 1)).toBeNull();
    expect(fs.existsSync(path.join(dir, 'live-resume.bin'))).toBe(false);
    fs.writeFileSync(path.join(dir, 'live-resume.bin'), 'garbage');
    expect(store().load()).toBeNull();
    expect(fs.existsSync(path.join(dir, 'live-resume.bin'))).toBe(false);
  });

  it('지우면 없다', () => {
    store().save({ startedAt: 1000, opts });
    store().clear();
    expect(store().info(2000)).toBeNull();
  });
});
