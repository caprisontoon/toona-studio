import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../state/store';
import { byFields, getPath, setPath, webUrlFor, type WidgetApi } from '../../api/widgetSettings';
import type { HttpResult, ServerCall } from '../../api/toonaServer';
import { WidgetSync, statusOf, type SyncSnapshot } from './widgetSync';
import type { WidgetKind, WidgetOptions } from '../store';

describe('widgetSettings 값 이름 표', () => {
  const rules = byFields(
    [
      { local: 'fontSize', server: 'font.size' },
      { local: 'showImage', server: 'show_image', read: (v) => v === 1 || v === '1', write: (v) => (v ? 1 : 0) },
    ],
    'data',
  );

  it('응답에서 아는 값만 꺼낸다', () => {
    expect(rules.fromServer({ data: { font: { size: 40 }, show_image: '1', other: 'x' } })).toEqual({ fontSize: 40, showImage: true });
    expect(rules.fromServer({ data: { font: {} } })).toEqual({});
    expect(rules.fromServer({ nope: 1 })).toBeNull();
  });

  it('보낼 때 서버가 준 모르는 값은 그대로 싣는다', () => {
    const raw = { data: { font: { size: 40, family: 'Pretendard' }, show_image: 1, other: 'x' } };
    expect(rules.toServer({ fontSize: 52, showImage: false }, raw)).toEqual({ font: { size: 52, family: 'Pretendard' }, show_image: 0, other: 'x' });
  });

  it('getPath·setPath는 원본을 바꾸지 않는다', () => {
    const o = { a: { b: 1 } };
    const n = setPath(o, 'a.c', 2);
    expect(o).toEqual({ a: { b: 1 } });
    expect(getPath(n, 'a.c')).toBe(2);
  });

  it('웹에서 관리 주소는 연결한 서버를 따라간다', () => {
    expect(webUrlFor('https://toon.at/dashboard/alertbox', 'https://dev.toon.at')).toBe('https://dev.toon.at/dashboard/alertbox');
    expect(webUrlFor('https://toon.at/dashboard/alertbox', undefined)).toBe('https://toon.at/dashboard/alertbox');
  });
});

describe('WidgetSync', () => {
  const KIND = 'toonAlert' as WidgetKind;
  let settings: Record<string, WidgetOptions>;
  let calls: ServerCall[];
  let respond: (c: ServerCall) => Promise<HttpResult>;
  let notices: string[];
  let store: ReturnType<typeof createStore<SyncSnapshot>>;

  const api: WidgetApi = {
    load: { method: 'GET', path: '/dapi/test/fetch/{hash}' },
    save: { method: 'POST', path: '/dapi/test/save/{hash}', format: 'form' },
    ...byFields([{ local: 'fontSize', server: 'font_size' }], 'data'),
  };

  const make = () =>
    new WidgetSync(
      {
        call: (c) => {
          calls.push(c);
          return respond(c);
        },
        read: (k) => settings[k],
        write: (k, p) => {
          settings[k] = { ...settings[k], ...p } as WidgetOptions;
        },
        notify: (m) => notices.push(m),
      },
      { [KIND]: api },
      store,
      800,
    );

  beforeEach(() => {
    vi.useFakeTimers();
    settings = { toonAlert: { fontSize: 36, color: '#fff' } };
    calls = [];
    notices = [];
    store = createStore<SyncSnapshot>({ host: '', connected: false, status: {} });
    respond = async (c) => (c.path.includes('fetch') ? { status: 200, body: { data: { font_size: 48, extra: 'keep' } } } : { status: 200, body: { result: 'ok' } });
  });
  afterEach(() => vi.useRealTimers());

  it('로그인하면 계정 설정을 받아 스튜디오에 넣는다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    expect(settings.toonAlert).toEqual({ fontSize: 48, color: '#fff' });
    expect(statusOf(store.get(), KIND, { [KIND]: api }).state).toBe('synced');
    expect(store.get().host).toBe('https://dev.toon.at');
  });

  it('서버 규칙이 없는 위젯은 이 PC 저장(local)이다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    expect(statusOf(store.get(), 'toonGoal' as WidgetKind, { [KIND]: api }).state).toBe('local');
  });

  it('바꾸면 0.8초 뒤 한 번만 저장하고, 모르는 값은 보존한다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    calls = [];
    settings.toonAlert = { ...settings.toonAlert, fontSize: 50 };
    s.changed(KIND);
    settings.toonAlert = { ...settings.toonAlert, fontSize: 60 };
    s.changed(KIND);
    expect(store.get().status[KIND]?.state).toBe('saving');
    await vi.advanceTimersByTimeAsync(800);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/dapi/test/save/{hash}', form: { font_size: 60, extra: 'keep' } });
    expect(store.get().status[KIND]?.state).toBe('synced');
  });

  it('바꿨다가 되돌리면 저장하지 않는다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    calls = [];
    settings.toonAlert = { ...settings.toonAlert, fontSize: 50 };
    s.changed(KIND);
    settings.toonAlert = { ...settings.toonAlert, fontSize: 48 };
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(0);
    expect(store.get().status[KIND]?.state).toBe('synced');
  });

  it('저장에 실패하면 이 PC 값은 두고 저장 못 함으로 알린다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    respond = async () => ({ status: 500, body: null });
    settings.toonAlert = { ...settings.toonAlert, fontSize: 70 };
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(800);
    expect(settings.toonAlert.fontSize).toBe(70);
    expect(store.get().status[KIND]?.state).toBe('error');
    expect(notices).toHaveLength(1);
  });

  it('계정 설정을 받기 전에는 저장하지 않는다 (받기 전 값으로 계정을 덮지 않게)', async () => {
    respond = async () => ({ status: 500, body: null });
    const s = make();
    await s.enter('https://dev.toon.at');
    expect(store.get().status[KIND]?.state).toBe('error');
    calls = [];
    settings.toonAlert = { ...settings.toonAlert, fontSize: 99 };
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(0);
  });

  it('로그아웃하면 늦게 도착한 이전 계정 응답을 버린다', async () => {
    let release!: (r: HttpResult) => void;
    respond = () => new Promise((r) => (release = r));
    const s = make();
    const entering = s.enter('https://dev.toon.at');
    s.leave();
    release({ status: 200, body: { data: { font_size: 12 } } });
    await entering;
    expect(settings.toonAlert.fontSize).toBe(36);
    expect(store.get().connected).toBe(false);
  });
});
