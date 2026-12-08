import { describe, expect, it } from 'vitest';
import { encodePs, psQuote, relaunchScript } from './updateHelper';

describe('업데이트 설치 도우미', () => {
  it('경로의 작은따옴표를 PowerShell 방식으로 겹쳐 쓴다', () => {
    expect(psQuote("C:\\Users\\o'neil\\a b")).toBe("'C:\\Users\\o''neil\\a b'");
  });

  it('프로그램이 끝나길 기다린 뒤 조용히 설치하고 다시 켠다', () => {
    const s = relaunchScript({ pid: 1234, installer: 'C:\\tmp\\Setup 0.4.8.exe', exe: 'C:\\Apps\\ToonationStudio\\ToonationStudio.exe', logDir: 'C:\\Data\\logs', from: '0.4.7', to: '0.4.8' });
    const wait = s.indexOf('Wait-Process -Id 1234');
    const install = s.indexOf("'C:\\tmp\\Setup 0.4.8.exe' -ArgumentList '--updated','/S' -PassThru -Wait");
    const relaunch = s.indexOf("Start-Process -FilePath $exe -ArgumentList '--updated'");
    expect(wait).toBeGreaterThan(0);
    expect(install).toBeGreaterThan(wait);
    expect(relaunch).toBeGreaterThan(install);
    // 다시 켜기는 직접 하므로 설치 파일에 --force-run을 주지 않는다 (두 번 켜짐 방지)
    expect(s).not.toContain('--force-run');
    expect(s).toContain('helper started (0.4.7 -> 0.4.8)');
  });

  it('시작 표시 파일을 맨 먼저 만든다 (메인이 도우미가 막혔는지 안다)', () => {
    const s = relaunchScript({ pid: 1, installer: 'C:\\i.exe', exe: 'C:\\a.exe', logDir: 'C:\\L', from: '1', to: '2', startedFile: 'C:\\T\\up.ok' });
    const mark = s.indexOf("Set-Content -LiteralPath 'C:\\T\\up.ok' -Value 'ok'");
    expect(mark).toBeGreaterThan(0);
    expect(mark).toBeLessThan(s.indexOf('Wait-Process'));
    expect(relaunchScript({ pid: 1, installer: 'C:\\i.exe', exe: 'C:\\a.exe', logDir: 'C:\\L', from: '1', to: '2' })).not.toContain('Set-Content');
  });

  it('인코딩된 명령은 UTF-16LE로 되돌릴 수 있다', () => {
    const s = "L '투네이션'";
    expect(Buffer.from(encodePs(s), 'base64').toString('utf16le')).toBe(s);
  });
});
