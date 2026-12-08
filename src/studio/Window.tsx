// 안쪽 창 (스트림랩스의 자식 창 자리: 설정·위젯 설정·소스 추가·라이브 하기).
// 프로그램 창 위에 가림막과 함께 띄운다. Esc 또는 X로 닫는다.
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/** 열린 안쪽 창 순서: Esc는 맨 위 창만 닫는다 (라이브 하기 위에 설정을 연 경우 등) */
const stack: object[] = [];

export function ChildWindow({ title, onClose, width = 900, height = 640, footer, children, testId }: { title: ReactNode; onClose: () => void; width?: number; height?: number; footer?: ReactNode; children: ReactNode; testId?: string }) {
  const me = useRef({});
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const id = me.current;
    stack.push(id);
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stack[stack.length - 1] === id) close.current();
    };
    window.addEventListener('keydown', h);
    return () => {
      window.removeEventListener('keydown', h);
      stack.splice(stack.indexOf(id), 1);
    };
  }, []);
  return (
    <div data-modal className="fixed inset-0 z-modal flex items-center justify-center bg-scrim p-6" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={typeof title === 'string' ? title : undefined} data-testid={testId} style={{ width, height }} className="pop max-w-full max-h-full flex flex-col rounded-card bg-canvas border border-line shadow-float overflow-hidden">
        <header className="h-11 shrink-0 flex items-center gap-2 pl-4 pr-1.5 border-b border-line bg-surface">
          <h2 className="flex-1 min-w-0 truncate text-body font-bold text-text">{title}</h2>
          <button aria-label="닫기" onClick={onClose} className="w-8 h-8 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised">
            <X size={16} />
          </button>
        </header>
        <div className="flex-1 min-h-0">{children}</div>
        {footer && <footer className="shrink-0 min-h-[52px] flex items-center gap-2 px-4 py-2 border-t border-line bg-surface">{footer}</footer>}
      </div>
    </div>
  );
}
