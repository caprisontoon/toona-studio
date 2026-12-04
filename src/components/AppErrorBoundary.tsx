// 화면 전체 오류 대비: React 오류로 화면이 통째로 사라지면(창 틀도 없어져 닫을 수도 없음) 대신 안내를 보여 준다.
// 오류는 오류 기록 파일에 남기고, [다시 불러오기]로 화면만 새로 띄운다 (방송 엔진은 따로 돌아서 송출은 계속된다).
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { desktop } from '../platform';

/** 화면 쪽 오류를 오류 기록 파일로 (설치형에서만) */
export function logError(where: string, err: unknown, extra = '') {
  const msg = err instanceof Error ? `${err.message}\n${(err.stack ?? '').split('\n').slice(1, 6).join('\n')}` : String(err);
  try {
    desktop?.app.log?.('error', `${where}: ${msg}${extra ? `\n${extra}` : ''}`);
  } catch {
    /* 무시 */
  }
}

/** 잡지 못한 오류·Promise 오류도 기록 */
export function installErrorLogging() {
  window.addEventListener('error', (e) => logError('잡지 못한 오류', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError('처리하지 않은 Promise 오류', e.reason));
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logError('화면 오류', error, (info.componentStack ?? '').split('\n').slice(0, 8).join('\n'));
  }

  render() {
    if (!this.state.error) return this.props.children;
    const btn = 'h-9 px-4 rounded-[6px] text-[14px] font-semibold';
    return (
      <div className="h-full flex flex-col bg-[#0e0f12] text-white">
        {/* 창 틀이 사라지므로 끌어서 옮길 수 있는 줄과 닫기 버튼을 따로 둔다 */}
        <div className="h-8 shrink-0 flex items-center justify-end [-webkit-app-region:drag]">
          <button aria-label="닫기" onClick={() => desktop?.window.close()} className="h-8 w-11 [-webkit-app-region:no-drag] hover:bg-red-600">
            ✕
          </button>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-[18px] font-bold">화면에 문제가 생겼어요</p>
          <p className="text-[14px] text-white/70">방송 중이었다면 송출은 계속되고 있어요. 화면을 다시 불러와 주세요.</p>
          <p className="max-w-[640px] text-[12px] text-white/40 break-all">{this.state.error.message}</p>
          <div className="mt-2 flex gap-2">
            <button className={`${btn} bg-[#0064ff] hover:bg-[#0050cc]`} onClick={() => (desktop?.app.reload ? desktop.app.reload() : location.reload())}>
              다시 불러오기
            </button>
            {desktop?.app.openLogs && (
              <button className={`${btn} bg-white/10 hover:bg-white/20`} onClick={() => desktop?.app.openLogs()}>
                오류 기록 폴더 열기
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
