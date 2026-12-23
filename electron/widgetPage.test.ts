import { describe, expect, it } from 'vitest';
import type { EngineSnapshot } from '../src/studio/engineSpec';
import { withWidgetPages } from './widgetPage';

const src = (id: string, kind: string, account?: boolean) => ({ id, kind, visible: true, x: 0, y: 0, w: 1, h: 1, ...(account ? { account } : {}) });
const snap = { scenes: [{ id: 'a', sources: [src('1', 'toonAlert', true), src('2', 'toonAlert'), src('3', 'webcam', true)] }] } as unknown as EngineSnapshot;
const pages = (s: EngineSnapshot) => s.scenes[0].sources.map((x) => x.page);

describe('투네이션 위젯 페이지 주소', () => {
  it('표시된 투네이션 위젯에만 로그인한 서버·해시로 주소를 채운다', () => {
    expect(pages(withWidgetPages(snap, { toona: { host: 'https://dev.example', hash: 'h1' }, chear: null }))).toEqual(['https://dev.example/widget/alertbox/h1', undefined, undefined]);
  });
  it('로그인 전이면 그대로 둔다', () => {
    expect(withWidgetPages(snap, { toona: null, chear: null })).toBe(snap);
  });
  it('치어 위젯은 치어에 연결됐을 때만 치어 주소를 채운다', () => {
    const chearSnap = { scenes: [{ id: 'a', sources: [{ ...src('1', 'chearChat', true), options: { fade: 5 } }, src('2', 'chearAlert', true), src('3', 'toonAlert', true)] }] } as unknown as EngineSnapshot;
    const chear = { host: 'https://c.example', channelKey: 'ck', alertKey: 'ak' };
    expect(pages(withWidgetPages(chearSnap, { toona: null, chear }))).toEqual(['https://c.example/embed/ck/overlay?fade=5', 'https://c.example/alert/ak', undefined]);
    expect(pages(withWidgetPages(chearSnap, { toona: { host: 'https://t.example', hash: 'h' }, chear: null }))).toEqual([undefined, undefined, 'https://t.example/widget/alertbox/h']);
  });
});
