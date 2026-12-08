// 업데이트 설치 도우미: 프로그램이 꺼진 뒤 설치 파일을 돌리고, 끝나면 프로그램을 다시 켠다.
//
// 예전에는 electron-updater가 설치 파일을 "조용히 설치하고 다시 켜기"로 바로 띄웠는데,
// 프로그램(방송 엔진 포함)이 다 꺼지기 전에 설치 파일이 시작되거나 설치가 중간에 실패하면
// 아무것도 다시 켜지지 않았다. 그래서 설치 폴더 밖(윈도우 PowerShell)에서 도는 작은 스크립트가
//   1) 이 프로그램이 끝날 때까지 기다리고  2) 설치 파일을 조용히 돌려 끝날 때까지 기다린 뒤
//   3) 설치가 성공했든 실패했든 프로그램을 다시 켠다 (실패하면 예전 버전이 그대로 켜진다).
// 단계마다 오류 기록 파일(logs/studio-날짜.log)에 한 줄씩 남긴다 (영문만: 윈도우 기본 인코딩 문제 방지).

export interface RelaunchPlan {
  /** 끝나기를 기다릴 이 프로그램 프로세스 번호 */
  pid: number;
  /** 받아 둔 설치 파일 */
  installer: string;
  /** 다시 켤 프로그램 (설치 폴더의 실행 파일) */
  exe: string;
  /** 오류 기록 폴더 */
  logDir: string;
  from: string;
  to: string;
  /** 도우미가 실제로 시작했다는 표시 파일 (보안 프로그램이 PowerShell을 막으면 안 생긴다 → 메인이 다른 방식으로 설치) */
  startedFile?: string;
}

/** PowerShell 작은따옴표 문자열 */
/** PowerShell 작은따옴표 문자열. PowerShell은 ‘ ’ ‚ ‛ 도 작은따옴표로 보므로 같이 두 번 쓴다 */
export const psQuote = (s: string) => `'${s.replace(/['\u2018-\u201B]/g, (m) => m + m)}'`;

export function relaunchScript(p: RelaunchPlan): string {
  const tag = `${p.from} -> ${p.to}`.replace(/[^0-9A-Za-z.\- >]/g, '');
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$logDir = ${psQuote(p.logDir)}`,
    `function L($t) { $f = Join-Path $logDir ('studio-' + (Get-Date -Format 'yyyy-MM-dd') + '.log'); Add-Content -LiteralPath $f -Value ((Get-Date -Format 'HH:mm:ss') + ' [info] [update] ' + $t) }`,
    ...(p.startedFile ? [`Set-Content -LiteralPath ${psQuote(p.startedFile)} -Value 'ok'`] : []),
    `L ${psQuote(`helper started (${tag})`)}`,
    // 1) 프로그램이 끝날 때까지 (최대 30초)
    `Wait-Process -Id ${Math.trunc(p.pid)} -Timeout 30`,
    'Start-Sleep -Milliseconds 500',
    // 2) 조용히 설치하고 끝날 때까지 기다린다 (다시 켜기는 여기서 직접 하므로 --force-run은 넣지 않는다)
    'L \'installer started\'',
    `$p = Start-Process -FilePath ${psQuote(p.installer)} -ArgumentList '--updated','/S' -PassThru -Wait`,
    "if ($p) { L ('installer exit code ' + $p.ExitCode) } else { L 'installer could not start' }",
    'Start-Sleep -Milliseconds 800',
    // 3) 이미 켜져 있지 않으면 다시 켠다
    `$exe = ${psQuote(p.exe)}`,
    "$running = Get-Process | Where-Object { $_.Path -eq $exe }",
    "if ($running) { L 'app already running' } elseif (Test-Path -LiteralPath $exe) { Start-Process -FilePath $exe -ArgumentList '--updated'; L 'app relaunched' } else { L 'app file missing after install' }",
  ].join('\n');
}

/** powershell -EncodedCommand 값 (UTF-16LE base64): 경로에 공백·따옴표가 있어도 깨지지 않는다 */
export const encodePs = (script: string) => Buffer.from(script, 'utf16le').toString('base64');
