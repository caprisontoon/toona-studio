import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../state/store';
import { byFields, canSaveTo, getPath, saveCall, setPath, webUrlFor, type Conf, type WidgetApi } from '../../api/widgetSettings';
import type { HttpResult, ServerCall } from '../../api/toonaServer';
import { WidgetSync, statusOf, type SyncSnapshot } from './widgetSync';
import type { WidgetKind, WidgetOptions } from '../store';

describe('widgetSettings 값 이름 표', () => {
  const rules = byFields([
    { local: 'fontSize', server: 'font.size' },
    { local: 'showImage', server: 'show_image', read: (v) => v === 1 || v === '1', write: (v) => (v ? 1 : 0) },
    { local: 'layout', server: 'layout', write: (v) => (v === 'above' ? 1 : undefined) },
  ]);

  it('서버 설정에서 아는 값만 꺼낸다', () => {
    expect(rules.fromServer({ font: { size: 40 }, show_image: '1', other: 'x' })).toEqual({ fontSize: 40, showImage: true });
    expect(rules.fromServer({ font: {} })).toEqual({});
  });

  it('보낼 때 바꾼 칸만 덮고 나머지 서버 값은 그대로 싣는다', () => {
    const conf = { font: { size: 40, family: 'Pretendard' }, show_image: 1, other: 'x' };
    expect(rules.toServer({ fontSize: 52, showImage: false }, conf, ['fontSize'])).toEqual({ conf: { font: { size: 52, family: 'Pretendard' }, show_image: 1, other: 'x' }, skipped: [] });
  });

  it('서버에 없는 값은 보내지 않고 알려 준다', () => {
    expect(rules.toServer({ layout: 'text' }, { layout: 3 }, ['layout'])).toEqual({ conf: { layout: 3 }, skipped: ['layout'] });
  });

  it('운영 서버에는 저장하지 않는다', () => {
    expect(canSaveTo('https://dev.toon.at')).toBe(true);
    expect(canSaveTo('https://toon.at')).toBe(false);
  });

  it('저장 요청은 크리에이터 페이지처럼 multipart다', () => {
    const base = { load: { method: 'GET' as const, path: '/a' }, parse: () => null, ...rules };
    expect(saveCall({ ...base, save: { method: 'POST', path: '/b', format: 'data' } }, { a: 1 }).multipart).toEqual({ data: '{"a":1}' });
    expect(saveCall({ ...base, save: { method: 'POST', path: '/b', format: 'fields' } }, { a: 1, b: '' }).multipart).toEqual({ a: '1', b: '' });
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
    save: { method: 'POST', path: '/dapi/test/save/{hash}', format: 'data' },
    parse: (res) => (getPath(res, 'data') as Conf | undefined) ?? null,
    ...byFields([
      { local: 'fontSize', server: 'font_size' },
      { local: 'layout', server: 'layout', read: (v) => (v === 1 ? 'above' : undefined), write: (v) => (v === 'above' ? 1 : undefined) },
    ]),
    saved: (res) => !!res && typeof res === 'object' && !('error' in res),
  };

  const sent = (c: ServerCall) => JSON.parse(c.multipart!.data) as Conf;
  const change = (p: Record<string, string | number>) => {
    settings.toonAlert = { ...settings.toonAlert, ...p };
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
    store = createStore<SyncSnapshot>({ host: '', connected: false, status: {}, groups: [], presets: [], preset: '' });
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
    // 저장 직전에 다시 받고, 그 위에 바꾼 값만 덮어 보낸다
    expect(calls.map((c) => c.method)).toEqual(['GET', 'POST']);
    expect(calls[1].path).toBe('/dapi/test/save/{hash}');
    expect(sent(calls[1])).toEqual({ font_size: 60, extra: 'keep' });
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
    const waiting: ((r: HttpResult) => void)[] = [];
    respond = () => new Promise((r) => waiting.push(r));
    const s = make();
    const entering = s.enter('https://dev.toon.at');
    s.leave();
    waiting.forEach((r) => r({ status: 200, body: { data: { font_size: 12 } } }));
    await entering;
    expect(settings.toonAlert.fontSize).toBe(36);
    expect(store.get().connected).toBe(false);
  });

  it('저장하기 전에 크리에이터 페이지에서 바꾼 값을 지우지 않고 받아온다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    respond = async (c) => (c.method === 'GET' ? { status: 200, body: { data: { font_size: 48, layout: 1, extra: 'web' } } } : { status: 200, body: {} });
    calls = [];
    change({ fontSize: 60 });
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(800);
    expect(sent(calls[1])).toEqual({ font_size: 60, layout: 1, extra: 'web' });
    expect(settings.toonAlert).toMatchObject({ fontSize: 60, layout: 'above' });
  });

  it('계정과 짝이 없는 칸만 바꾸면 저장하지 않는다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    calls = [];
    change({ color: '#000' });
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(0);
    expect(store.get().status[KIND]?.state).toBe('synced');
  });

  it('스튜디오에만 있는 값은 이 PC에 남기고, 다른 칸 저장·다시 받기에도 지킨다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    respond = async (c) => (c.method === 'GET' ? { status: 200, body: { data: { font_size: 48, layout: 1 } } } : { status: 200, body: {} });
    calls = [];
    change({ layout: 'text' });
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(800);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(store.get().status[KIND]).toMatchObject({ state: 'synced', partial: true });
    s.reload(KIND);
    await vi.advanceTimersByTimeAsync(0);
    expect(settings.toonAlert.layout).toBe('text');
  });

  it('저장하는 동안 또 바꾸면 끝난 뒤 이어서 저장한다 (한 번에 하나씩)', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    let release!: () => void;
    respond = (c) => (c.method === 'GET' ? Promise.resolve({ status: 200, body: { data: { font_size: 48 } } }) : new Promise((r) => (release = () => r({ status: 200, body: {} }))));
    calls = [];
    change({ fontSize: 60 });
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(800);
    change({ fontSize: 70 });
    s.changed(KIND);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    release();
    await vi.advanceTimersByTimeAsync(800);
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(sent(posts[1])).toEqual({ font_size: 70 });
    expect(settings.toonAlert.fontSize).toBe(70);
  });

  it('200이어도 본문에 error가 있거나 로그인 페이지(HTML)면 저장 실패다', async () => {
    for (const body of [{ error: 'x' }, '<html></html>']) {
      settings.toonAlert = { fontSize: 1 };
      const s = make();
      await s.enter('https://dev.toon.at');
      respond = async (c) => (c.method === 'GET' ? { status: 200, body: { data: { font_size: 48 } } } : { status: 200, body });
      change({ fontSize: 60 });
      s.changed(KIND);
      await vi.advanceTimersByTimeAsync(800);
      expect(store.get().status[KIND]).toMatchObject({ state: 'error', failed: 'save' });
    }
  });

  it('운영 서버에서는 받기만 하고, 이 PC에서 바꾼 값은 다시 받아도 남는다', async () => {
    const s = make();
    await s.enter('https://toon.at');
    expect(store.get().status[KIND]?.state).toBe('readonly');
    calls = [];
    change({ fontSize: 60 });
    s.changed(KIND);
    s.reload(KIND);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(settings.toonAlert.fontSize).toBe(60);
  });

  it('프리셋 그룹을 바꾸면 새 그룹의 설정을 받고, 실패하면 알리고 서버 상태로 맞춘다', async () => {
    let active = 1;
    let fail = false;
    respond = async (c) => {
      if (c.path.includes('/switch')) {
        if (fail) return { status: 200, body: { code: 409, message: 'SwitchFailed' } };
        active = (c.json as { idx: number }).idx;
        return { status: 200, body: { code: 200 } };
      }
      if (c.path.includes('/list')) return { status: 200, body: { data: { groups: [1, 2].map((idx) => ({ idx, groupName: `g${idx}`, isActive: idx === active })) } } };
      return { status: 200, body: { data: { font_size: active * 10 } } };
    };
    const s = make();
    await s.enter('https://dev.toon.at');
    expect(store.get().groups.map((g) => g.active)).toEqual([true, false]);
    await s.switchGroup(2);
    expect(settings.toonAlert.fontSize).toBe(20);
    expect(store.get().groups.map((g) => g.active)).toEqual([false, true]);
    fail = true;
    await s.switchGroup(1);
    expect(notices).toHaveLength(1);
    expect(settings.toonAlert.fontSize).toBe(20);
    expect(store.get().status[KIND]?.state).toBe('synced');
  });

  describe('프리셋', () => {
    const presetApi = (id = 'item1'): WidgetApi => ({
      ...api,
      ...byFields([{ local: 'fontSize', server: `${id}.font_size` }]),
      presets: (c) => Object.keys(c).map((k) => ({ id: k, no: Number(k.slice(4)), min: 1000, exact: false, on: true })),
      forPreset: presetApi,
    });
    let conf: Conf;
    const enter = async () => {
      conf = { item1: { font_size: 10 }, item2: { font_size: 20 } };
      respond = async (c) => {
        if (c.path.includes('/preset-group')) return { status: 200, body: {} };
        if (c.method === 'POST') conf = sent(c);
        return { status: 200, body: { data: conf } };
      };
      const s = new WidgetSync({ call: (c) => (calls.push(c), respond(c)), read: (k) => settings[k], write: (k, p) => (settings[k] = { ...settings[k], ...p } as WidgetOptions), notify: (m) => notices.push(m) }, { toonAlert: presetApi() }, store);
      await s.enter('https://dev.toon.at');
      return s;
    };

    it('고른 프리셋의 값을 받고, 바꾸면 그 프리셋에만 저장한다', async () => {
      const s = await enter();
      expect([store.get().preset, settings.toonAlert.fontSize]).toEqual(['item1', 10]);
      s.selectPreset('item2');
      await vi.advanceTimersByTimeAsync(0);
      expect(settings.toonAlert.fontSize).toBe(20);
      change({ fontSize: 25 });
      s.changed(KIND);
      s.selectPreset('item1'); // 저장하기 전에는 다른 프리셋으로 못 옮긴다
      expect(store.get().preset).toBe('item2');
      await vi.advanceTimersByTimeAsync(1000);
      expect(conf).toEqual({ item1: { font_size: 10 }, item2: { font_size: 25 } });
    });

    it('조용히 다시 받기: 웹에서 바꾼 값이 들어오고, 저장할 것이 있으면 덮지 않는다', async () => {
      const s = await enter();
      conf = { item1: { font_size: 33 }, item2: { font_size: 20 } };
      await s.refresh(KIND);
      expect(settings.toonAlert.fontSize).toBe(33);
      expect(calls.some((c) => c.method === 'POST')).toBe(false);
      change({ fontSize: 40 });
      s.changed(KIND);
      await s.refresh(KIND);
      expect(settings.toonAlert.fontSize).toBe(40);
    });

    it('고치던 프리셋이 웹에서 지워지면 1번으로 옮기고, 지워진 값은 저장하지 않는다', async () => {
      const s = await enter();
      s.selectPreset('item2');
      await vi.advanceTimersByTimeAsync(0);
      conf = { item1: { font_size: 10 } };
      change({ fontSize: 25 });
      s.changed(KIND);
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.get().status[KIND]?.state).toBe('error');
      expect(conf).toEqual({ item1: { font_size: 10 } });
      s.reload(KIND); // [다시 시도] → 계정 값으로 새로 맞춘다
      await vi.advanceTimersByTimeAsync(0);
      expect([store.get().preset, store.get().status[KIND]?.state, settings.toonAlert.fontSize]).toEqual(['item1', 'synced', 10]);
      const s2 = await enter();
      s2.selectPreset('item2');
      await vi.advanceTimersByTimeAsync(0);
      conf = { item1: { font_size: 11 } };
      await s2.refresh(KIND);
      expect([store.get().preset, settings.toonAlert.fontSize]).toEqual(['item1', 11]);
    });
  });

  it('저장하지 못한 값이 있거나 운영 서버면 프리셋 그룹을 바꾸지 않는다', async () => {
    const s = make();
    await s.enter('https://dev.toon.at');
    change({ fontSize: 60 });
    s.changed(KIND);
    await s.switchGroup(2);
    await s.enter('https://toon.at');
    await s.switchGroup(2);
    expect(calls.some((c) => c.path.includes('/switch'))).toBe(false);
  });
});
