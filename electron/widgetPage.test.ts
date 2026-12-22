import { describe, expect, it } from 'vitest';
import type { EngineSnapshot } from '../src/studio/engineSpec';
import { withWidgetPages } from './widgetPage';

const src = (id: string, kind: string, account?: boolean) => ({ id, kind, visible: true, x: 0, y: 0, w: 1, h: 1, ...(account ? { account } : {}) });
const snap = { scenes: [{ id: 'a', sources: [src('1', 'toonAlert', true), src('2', 'toonAlert'), src('3', 'webcam', true)] }] } as unknown as EngineSnapshot;
const pages = (s: EngineSnapshot) => s.scenes[0].sources.map((x) => x.page);

describe('투네이션 위젯 페이지 주소', () => {
  it('표시된 투네이션 위젯에만 로그인한 서버·해시로 주소를 채운다', () => {
    expect(pages(withWidgetPages(snap, { host: 'https://dev.example', hash: 'h1' }))).toEqual(['https://dev.example/widget/alertbox/h1', undefined, undefined]);
  });
  it('로그인 전이면 그대로 둔다', () => {
    expect(withWidgetPages(snap, null)).toBe(snap);
  });
});
