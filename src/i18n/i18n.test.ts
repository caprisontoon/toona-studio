import { afterEach, describe, expect, it } from 'vitest';
import { setDictionaryForTest, tr } from './index';
import { translateProps } from './translateProps';

describe('화면 언어', () => {
  afterEach(() => setDictionaryForTest('ko', {}));

  it('한국어면 그대로, 번역표에 있으면 바꾸고 앞뒤 빈칸은 둔다', () => {
    setDictionaryForTest('en', { 장면: 'Scenes' });
    expect(tr(' 장면 ')).toBe(' Scenes ');
    expect(tr('없는 문구')).toBe('없는 문구');
    expect(tr('abc')).toBe('abc');
    setDictionaryForTest('ko', { 장면: 'Scenes' });
    expect(tr('장면')).toBe('장면');
  });

  it('무늬: 값 자리를 맞추고, 값이 문구면 그것도 번역한다', () => {
    setDictionaryForTest('en', { '지금 기능 창 {0}개': '{0} docks now', '{0} · {1}초': '{0} · {1}s', 페이드: 'Fade', '「{0}」 장면으로 전환': 'Switch to “{0}”' });
    expect(tr('지금 기능 창 3개')).toBe('3 docks now');
    expect(tr('페이드 · 0.3초')).toBe('Fade · 0.3s');
    // 사용자가 지은 이름은 그대로
    expect(tr('「토크 방송」 장면으로 전환')).toBe('Switch to “토크 방송”');
  });

  it('통째로 없으면 구분 기호로 나눠 조각마다 번역한다', () => {
    setDictionaryForTest('en', { 페이드: 'Fade', 설정: 'Settings', 일반: 'General' });
    expect(tr('페이드 (300ms)')).toBe('Fade (300ms)');
    expect(tr('설정 › 일반')).toBe('Settings › General');
    // 아무 조각도 없으면 그대로
    expect(tr('토크 (방송)')).toBe('토크 (방송)');
    // 안쪽에서 덜 번역된 결과가 바깥 번역에 섞이지 않는다
    setDictionaryForTest('en', { '{0}초': '{0} sec', '{0} · {1}초': '{0} · {1}s', 페이드: 'Fade', '효과: {0}': 'Effect: {0}' });
    tr('효과: 페이드 · 0.3초');
    expect(tr('페이드 · 0.3초')).toBe('Fade · 0.3s');
  });

  it('JSX: 글자+값 자식은 이어 붙여 맞추고, HTML 요소 속성만 바꾼다', () => {
    setDictionaryForTest('en', { '소스 {0}개': '{0} sources', 닫기: 'Close', 이름: 'Name' });
    expect(translateProps('span', { children: ['소스 ', 3, '개'] })!.children).toBe('3 sources');
    expect(translateProps('button', { title: '닫기', 'aria-label': '닫기', children: '닫기' })).toEqual({ title: 'Close', 'aria-label': 'Close', children: 'Close' });
    // 컴포넌트 속성은 데이터일 수 있어 건드리지 않는다
    const Comp = () => null;
    expect(translateProps(Comp, { label: '이름' })).toEqual({ label: '이름' });
    // 요소가 섞인 자식은 글자 조각마다
    const el = { type: 'b' };
    expect(translateProps('p', { children: ['이름', el] })!.children).toEqual(['Name', el]);
  });
  it('translate="no" 요소(사용자가 쓴 글)는 번역하지 않는다', () => {
    setDictionaryForTest('en', { 방송: 'Stream' });
    expect(translateProps('span', { children: '방송' })!.children).toBe('Stream');
    expect(translateProps('span', { translate: 'no', children: '방송' })!.children).toBe('방송');
  });
});
