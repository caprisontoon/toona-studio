import { describe, expect, it } from 'vitest';
import { cleanupScript, withSlash } from './quitCleanup';

describe('끄기 정리 도우미', () => {
  it('설치 폴더 끝에 \\ 를 붙여 비슷한 이름의 다른 폴더를 건드리지 않는다', () => {
    expect(withSlash('C:\\Apps\\ToonationStudio')).toBe('C:\\Apps\\ToonationStudio\\');
    expect(withSlash('C:\\Apps\\ToonationStudio\\')).toBe('C:\\Apps\\ToonationStudio\\');
  });

  it('프로그램이 끝나길 기다린 뒤, 남은 프로세스가 스스로 끝나길 기다렸다가 정리한다', () => {
    const s = cleanupScript({ pid: 4321, installDir: "C:\\Users\\o'neil\\AppData\\Local\\Programs\\ToonationStudio", logDir: 'C:\\Data\\logs' });
    const cut = s.indexOf('$cut = Get-Date');
    const wait = s.indexOf('WaitForExit(15000)');
    const grace = s.indexOf('AddSeconds(10)');
    const stop = s.indexOf('stopping leftover');
    expect(cut).toBeGreaterThanOrEqual(0);
    expect(wait).toBeGreaterThan(cut);
    expect(grace).toBeGreaterThan(wait);
    expect(stop).toBeGreaterThan(grace);
    // 설치 폴더 안의 실행 파일만, 끄기를 누르기 전에 켜진 것만
    expect(s).toContain("$dir = 'C:\\Users\\o''neil\\AppData\\Local\\Programs\\ToonationStudio\\'");
    expect(s).toContain('$_.ExecutablePath.StartsWith($dir');
    expect(s).toContain('$_.CreationDate -lt $cut');
    expect(s).toContain('Get-Process -Id 4321');
  });

  it('기다리는 시간을 바꿀 수 있다', () => {
    const s = cleanupScript({ pid: 1, installDir: 'C:\\A', logDir: 'C:\\L', waitMainSec: 5, graceSec: 3 });
    expect(s).toContain('WaitForExit(5000)');
    expect(s).toContain('AddSeconds(3)');
  });
});
