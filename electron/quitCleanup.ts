// 끌 때 남는 프로세스 정리: 창을 닫았는데 작업 관리자에 프로그램이 남아 메모리를 쓰는 일을 막는다.
//
// 방송 엔진은 여러 프로세스로 돈다: 엔진 프로세스(utilityProcess) → OBS 엔진 서버(obs64.exe) →
// 브라우저 소스(obs-browser-page.exe)·오류 수집(crashpad_handler.exe)·녹화 저장(obs-ffmpeg-mux.exe).
// 윈도우는 부모가 끝나도 자식을 같이 끄지 않으므로, 엔진 정리가 늦거나 엔진 서버가 멈추면 이것들이 남는다.
//
// 그래서 끌 때 설치 폴더 밖(윈도우 PowerShell)에서 도는 작은 스크립트가
//   1) 이 프로그램이 끝나기를 기다리고 (15초 넘게 안 끝나면 강제로 끝내고)
//   2) 설치 폴더 안의 실행 파일로 돌던 프로세스가 스스로 끝나기를 10초까지 기다린 뒤 (녹화 파일 마무리 시간)
//   3) 그래도 남은 것을 끝낸다.
// 끄기를 누른 뒤에 새로 켠 프로세스(다시 켠 프로그램·업데이트 설치 파일)는 건드리지 않는다.
// 다른 프로그램(OBS 등)은 설치 폴더가 달라서 건드리지 않는다.
// 기록은 오류 기록 파일에 영문으로 한 줄씩 남긴다 (윈도우 기본 인코딩 문제 방지).

import { execFile } from 'node:child_process';
import { psQuote } from './updateHelper';

export interface CleanupPlan {
  /** 끝나기를 기다릴 이 프로그램(메인 프로세스) 번호 */
  pid: number;
  /** 설치 폴더 (이 안의 실행 파일로 돈 프로세스만 정리) */
  installDir: string;
  /** 오류 기록 폴더 */
  logDir: string;
  /** 메인 프로세스가 끝나기를 기다리는 시간 (초) */
  waitMainSec?: number;
  /** 남은 프로세스가 스스로 끝나기를 기다리는 시간 (초) */
  graceSec?: number;
}

/** 경로 끝에 \ 를 붙인다 (ToonationStudio 폴더가 ToonationStudio2 폴더와 헷갈리지 않게) */
export const withSlash = (dir: string) => (/[\\/]$/.test(dir) ? dir : `${dir}\\`);

export function cleanupScript(p: CleanupPlan): string {
  const waitMain = Math.max(1, Math.trunc(p.waitMainSec ?? 15));
  const grace = Math.max(0, Math.trunc(p.graceSec ?? 10));
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    // 이 시각보다 먼저 켜진 프로세스만 정리한다
    '$cut = Get-Date',
    `$logDir = ${psQuote(p.logDir)}`,
    `$dir = ${psQuote(withSlash(p.installDir))}`,
    `function L($t) { $f = Join-Path $logDir ('studio-' + (Get-Date -Format 'yyyy-MM-dd') + '.log'); Add-Content -LiteralPath $f -Value ((Get-Date -Format 'HH:mm:ss') + ' [info] [quit] ' + $t) }`,
    'function Left { Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) -and $_.CreationDate -lt $cut } }',
    // 1) 메인 프로세스가 끝나기를 기다린다
    `$main = Get-Process -Id ${Math.trunc(p.pid)}`,
    `if ($main -and -not $main.WaitForExit(${waitMain * 1000})) { L 'app did not exit in ${waitMain}s, forcing'; Stop-Process -Id ${Math.trunc(p.pid)} -Force }`,
    // 2) 남은 프로세스가 스스로 끝나기를 기다린다
    `$until = (Get-Date).AddSeconds(${grace})`,
    'do { $rest = @(Left); if ($rest.Count -eq 0) { break }; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $until)',
    // 3) 그래도 남았으면 끝낸다
    "if ($rest.Count -eq 0) { L 'clean exit' } else { foreach ($x in $rest) { L ('stopping leftover ' + [IO.Path]::GetFileName($x.ExecutablePath) + ' pid ' + $x.ProcessId); Stop-Process -Id $x.ProcessId -Force } }",
  ].join('\n');
}

/** 프로세스와 그 자식들을 함께 끝낸다 (윈도우는 taskkill /T, 그 밖은 그 프로세스만). 최대 3초 기다린다 */
export async function killTree(pid: number | undefined, fallback?: () => void): Promise<void> {
  if (!pid) return void fallback?.();
  if (process.platform !== 'win32') return void fallback?.();
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 3000);
    try {
      execFile('taskkill', ['/PID', String(Math.trunc(pid)), '/T', '/F'], { windowsHide: true }, (err) => {
        clearTimeout(timer);
        if (err) fallback?.();
        resolve();
      });
    } catch {
      clearTimeout(timer);
      fallback?.();
      resolve();
    }
  });
}
