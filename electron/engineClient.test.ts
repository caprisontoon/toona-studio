import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// utilityProcess 흉내: fork할 때마다 가짜 프로세스를 만들고 보낸 메시지를 모은다
const fake = vi.hoisted(() => ({ children: [] as { sent: { method?: string; args?: unknown[] }[]; emit: (ev: string, ...a: unknown[]) => boolean }[] }));
vi.mock('electron', () => ({
  utilityProcess: {
    fork: () => {
      const c = Object.assign(new EventEmitter(), { sent: [] as unknown[], postMessage(m: unknown) { c.sent.push(m); }, kill() {} });
      fake.children.push(c as never);
      return c;
    },
  },
}));
vi.mock('./appLog', () => ({ appLog: () => undefined }));

import { EngineClient } from './engineClient';
import type { EngineEvent, EngineSnapshot } from '../src/studio/engineSpec';

const win = { isDestroyed: () => false, getNativeWindowHandle: () => Buffer.from([1]) } as never;

describe('방송 엔진이 멈췄을 때', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake.children.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('다시 켜고 마지막 장면 모습·미리보기 자리를 다시 보낸다', () => {
    const events: EngineEvent[] = [];
    const c = new EngineClient((e) => events.push(e), () => ({ osnDirs: [], dataDir: '', videosDir: '', appVersion: '0' }), 'host.cjs');
    c.start('http://x', { width: 1280, height: 720, fps: 30 });
    const snap = { scenes: [] } as unknown as EngineSnapshot;
    c.sync(snap);
    c.showDisplay(win, 'main', { x: 0, y: 0, width: 100, height: 50 }, true);
    fake.children[0].emit('exit', 1);
    expect(events.at(-1)).toEqual({ type: 'status', status: { state: 'starting' } });
    vi.advanceTimersByTime(1000);
    expect(fake.children).toHaveLength(2);
    const methods = fake.children[1].sent.map((m) => m.method);
    expect(methods).toEqual([undefined, 'start', 'sync', 'showDisplay']);
    expect(fake.children[1].sent[2].args).toEqual([snap]);
  });

  it('송출 중이었다면 꺼졌다고 알리고, 5분 안에 3번 넘게 멈추면 더 켜지 않는다', () => {
    const events: EngineEvent[] = [];
    const c = new EngineClient((e) => events.push(e), () => ({ osnDirs: [], dataDir: '', videosDir: '', appVersion: '0' }), 'host.cjs');
    c.start('http://x', { width: 1280, height: 720, fps: 30 });
    fake.children[0].emit('message', { type: 'event', event: { type: 'stream', state: 'live' } });
    fake.children[0].emit('exit', 1);
    expect(events.some((e) => e.type === 'stream' && e.state === 'off')).toBe(true);
    for (let i = 1; i <= 3; i++) {
      vi.advanceTimersByTime(1000);
      fake.children[i].emit('exit', 1);
    }
    vi.advanceTimersByTime(5000);
    expect(fake.children).toHaveLength(4);
    expect(events.at(-1)).toMatchObject({ type: 'status', status: { state: 'error' } });
  });

  it('화면을 다시 불러오면 송출 상태를 다시 알려 준다', () => {
    const events: EngineEvent[] = [];
    const c = new EngineClient((e) => events.push(e), () => ({ osnDirs: [], dataDir: '', videosDir: '', appVersion: '0' }), 'host.cjs');
    c.start('http://x', { width: 1280, height: 720, fps: 30 });
    fake.children[0].emit('message', { type: 'event', event: { type: 'stream', state: 'live' } });
    events.length = 0;
    c.replayState();
    expect(events).toContainEqual({ type: 'stream', state: 'live' });
  });
});
