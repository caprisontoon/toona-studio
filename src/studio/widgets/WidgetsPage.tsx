// 위쪽 메뉴 [위젯]: 투네이션 위젯 고르기·추가·설정 (스트림랩스 위젯 갤러리 방식)
import { useState } from 'react';
import { useStore } from '../../state/store';
import { useData } from '../../lib/hooks';
import { addSource, activeScene, isWidget, openSettings, studioStore, type SourceKind } from '../store';
import { SBtn } from '../parts';
import { SearchBox, Showcase } from './Showcase';

export function WidgetsPage() {
  const [pick, setPick] = useState<SourceKind | null>('toonAlert');
  const [q, setQ] = useState('');
  const scene = useStore(studioStore, (s) => activeScene(s).name);
  const ready = useData((d) => d.session.phase === 'ready');
  const add = (k: SourceKind) => {
    const src = addSource(k);
    studioStore.set({ page: 'editor', ...(isWidget(k) ? { widgetEditor: k } : {}), selectedSourceId: src.id });
  };
  return (
    <div className="h-full flex flex-col">
      <header className="shrink-0 h-16 px-5 flex items-center gap-4 border-b border-line">
        <div className="min-w-0">
          <h1 className="text-[1.125rem] font-bold text-text">위젯</h1>
          <p className="text-caption text-text-tertiary">투네이션·치어 위젯을 골라 「{scene}」 장면에 넣고 설정해요</p>
        </div>
        <span className="flex-1" />
        {!ready && (
          <span className="flex items-center gap-2 text-caption text-warning-text">
            로그인하면 내 계정의 위젯 데이터가 보여요
            <SBtn size="sm" variant="primary" onClick={() => openSettings('toonation')}>로그인</SBtn>
          </span>
        )}
        <SearchBox value={q} onChange={setQ} />
      </header>
      <div className="flex-1 min-h-0">
        <Showcase tab="widgets" pick={pick} onPick={setPick} onAdd={add} query={q} />
      </div>
    </div>
  );
}
