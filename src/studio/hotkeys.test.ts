import { describe, expect, it } from 'vitest';
import { bindingMap, buildActions, canBeGlobal, comboFromEvent, conflictOf, keyOf, showKey, toAccelerator } from './hotkeys';

const ev = (code: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe('단축키', () => {
  it('키보드 입력 → 키 이름', () => {
    expect(comboFromEvent(ev('KeyS', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+S');
    expect(comboFromEvent(ev('Digit3'))).toBe('3');
    expect(comboFromEvent(ev('Numpad1'))).toBe('Num1');
    expect(comboFromEvent(ev('F9', { altKey: true }))).toBe('Alt+F9');
    expect(comboFromEvent(ev('Comma', { metaKey: true }))).toBe('Ctrl+,');
    expect(comboFromEvent(ev('ShiftLeft', { shiftKey: true }))).toBeNull();
    expect(comboFromEvent(ev('ArrowUp'))).toBeNull();
  });
  it('전역 단축키는 Ctrl·Alt 조합, F키, 숫자패드만', () => {
    expect(canBeGlobal('Ctrl+Shift+S')).toBe(true);
    expect(canBeGlobal('F5')).toBe(true);
    expect(canBeGlobal('Shift+F5')).toBe(true);
    expect(canBeGlobal('Num1')).toBe(true);
    expect(canBeGlobal('M')).toBe(false);
    expect(canBeGlobal('Shift+1')).toBe(false);
  });
  it('Electron 단축키 이름', () => {
    expect(toAccelerator('Ctrl+Shift+S')).toBe('Ctrl+Shift+S');
    expect(toAccelerator('Num1')).toBe('num1');
    expect(toAccelerator('Alt+NumAdd')).toBe('Alt+numadd');
  });
  it('장면·믹서 채널마다 단축키가 생기고 기본 키가 붙는다', () => {
    const scenes = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, name: `장면 ${i}` }));
    const a = buildActions(scenes, [{ id: 'mic', name: '마이크', kind: 'mic' }, { id: 'd', name: '데스크톱', kind: 'desktop' }]);
    expect(a.find((x) => x.id === 'scene:s0')?.def).toBe('1');
    expect(a.find((x) => x.id === 'scene:s9')?.def).toBe('');
    expect(a.find((x) => x.id === 'mute:mic')?.def).toBe('M');
    expect(a.find((x) => x.id === 'mute:d')?.def).toBe('');
  });
  it('바꾼 키 · 없음 · 겹침', () => {
    const a = buildActions([{ id: 's', name: 'A' }], [{ id: 'mic', name: '마이크', kind: 'mic' }]);
    const ov = { record: 'F9', 'mute:mic': '' };
    expect(keyOf(a.find((x) => x.id === 'record')!, ov)).toBe('F9');
    const m = bindingMap(a, ov);
    expect(m.get('F9')).toBe('record');
    expect(m.has('M')).toBe(false);
    expect(m.get('1')).toBe('scene:s');
    expect(conflictOf(a, ov, 'vcam', 'F9')?.id).toBe('record');
    expect(conflictOf(a, ov, 'record', 'F9')).toBeUndefined();
  });
  it('보이는 키 이름', () => {
    expect(showKey('Ctrl+Shift+S')).toBe('Ctrl + Shift + S');
    expect(showKey('Ctrl+,')).toBe('Ctrl + ,');
    expect(showKey('Num1')).toBe('숫자패드 1');
    expect(showKey('')).toBe('없음');
  });
});
