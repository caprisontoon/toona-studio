// 장면 컬렉션 관리 창 (장면 칸 머리 [컬렉션 이름 ▾] › 컬렉션 관리 / OBS 장면 가져오기).
// 왼쪽: 컬렉션 목록 / 오른쪽: 고른 컬렉션 열기·이름·복사·삭제, 또는 OBS 장면 가져오기.
import { AlertTriangle, Check, Copy, Download, FileUp, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { Toggle } from '../components/ui';
import { SBtn, Seg, inputCls } from './parts';
import { ChildWindow } from './Window';
import { importObsCollection, isObsCollection, type ObsCanvas } from './obsImport';
import { transitionLabel } from './transitions';
import { collectionSceneCount, createCollection, deleteCollection, duplicateCollection, mergeImportedAudio, renameCollection, setTransition, studioStore, switchCollection } from './store';

const CANVAS: [string, string][] = [
  ['1920x1080', '1920×1080'],
  ['1280x720', '1280×720'],
  ['2560x1440', '2560×1440'],
  ['3840x2160', '3840×2160'],
];

export function CollectionsWindow() {
  const open = useStore(studioStore, (s) => s.collectionsOpen);
  const collections = useStore(studioStore, (s) => s.collections);
  const current = useStore(studioStore, (s) => s.collectionId);
  const counts = useStore(studioStore, (s) => s.collections.map((c) => collectionSceneCount(c.id, s)).join(','));
  const [sel, setSel] = useState<string | 'import'>(open === 'import' ? 'import' : current);
  const close = () => studioStore.set({ collectionsOpen: null });
  const selected = collections.find((c) => c.id === sel);
  const count = counts.split(',').map(Number);
  return (
    <ChildWindow
      testId="collections-window"
      title="장면 컬렉션"
      onClose={close}
      width={880}
      height={620}
      footer={
        <>
          <span className="flex-1 text-caption text-text-tertiary">컬렉션마다 장면 묶음이 따로 있어요. 믹서·위젯 설정·전환 효과는 함께 써요.</span>
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="h-full flex">
        <aside className="w-[280px] shrink-0 border-r border-line bg-surface flex flex-col">
          <ul aria-label="컬렉션 목록" className="flex-1 overflow-y-auto p-2 space-y-1">
            {collections.map((c, i) => (
              <li key={c.id}>
                <button
                  aria-current={sel === c.id}
                  onClick={() => setSel(c.id)}
                  className={`w-full px-3 py-2 rounded-control text-left flex items-center gap-2 ${sel === c.id ? 'bg-brand-tint' : 'hover:bg-surface-raised'}`}
                >
                  <FolderOpen size={15} className="shrink-0 text-text-secondary" />
                  <span className="flex-1 min-w-0">
                    <span className={`block truncate text-body ${sel === c.id ? 'font-bold text-text' : 'font-semibold text-text-secondary'}`}>{c.name}</span>
                    <span className="block text-micro text-text-tertiary">장면 {count[i] ?? 0}개</span>
                  </span>
                  {c.id === current && <span className="shrink-0 text-micro font-bold text-link">사용 중</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className="p-2 border-t border-line space-y-1">
            <SBtn
              variant="ghost"
              className="w-full !justify-start"
              onClick={() => {
                const c = createCollection('새 컬렉션');
                setSel(c.id);
              }}
            >
              <Plus size={14} /> 새 컬렉션
            </SBtn>
            <SBtn variant={sel === 'import' ? 'secondary' : 'ghost'} className="w-full !justify-start" onClick={() => setSel('import')}>
              <FileUp size={14} /> OBS 장면 가져오기
            </SBtn>
          </div>
        </aside>
        <section className="flex-1 min-w-0 overflow-y-auto p-5">
          {sel === 'import' ? (
            <ObsImport onDone={(id) => setSel(id)} />
          ) : selected ? (
            <CollectionDetail key={selected.id} id={selected.id} name={selected.name} isCurrent={selected.id === current} canDelete={collections.length > 1} onSelect={setSel} />
          ) : (
            <p className="text-caption text-text-tertiary">왼쪽에서 컬렉션을 골라 주세요.</p>
          )}
        </section>
      </div>
    </ChildWindow>
  );
}

function CollectionDetail({ id, name, isCurrent, canDelete, onSelect }: { id: string; name: string; isCurrent: boolean; canDelete: boolean; onSelect: (id: string) => void }) {
  const [draft, setDraft] = useState(name);
  const [confirm, setConfirm] = useState(false);
  const scenes = useStore(studioStore, (s) => (id === s.collectionId ? s.scenes : (s.collectionData[id]?.scenes ?? [])));
  return (
    <div className="space-y-5">
      <label className="block">
        <span className="block text-caption text-text-secondary mb-1">이름</span>
        <input aria-label="컬렉션 이름" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => renameCollection(id, draft)} onKeyDown={(e) => e.key === 'Enter' && renameCollection(id, draft)} className={inputCls} />
      </label>
      <div className="flex flex-wrap gap-2">
        {isCurrent ? (
          <span className="h-8 px-3 inline-flex items-center gap-1.5 rounded-control bg-brand-tint text-link text-body font-semibold">
            <Check size={14} /> 지금 쓰는 컬렉션
          </span>
        ) : (
          <SBtn variant="primary" onClick={() => switchCollection(id)}>
            <FolderOpen size={14} /> 이 컬렉션 열기
          </SBtn>
        )}
        <SBtn
          variant="secondary"
          onClick={() => {
            const c = duplicateCollection(id);
            if (c) onSelect(c.id);
          }}
        >
          <Copy size={14} /> 복사
        </SBtn>
        <SBtn variant="secondary" onClick={() => studioStore.set({ collectionsOpen: null, settingsFile: { mode: 'export', collectionId: id } })}>
          <Download size={14} /> 파일로 내보내기
        </SBtn>
        {canDelete &&
          (confirm ? (
            <SBtn variant="danger" onClick={() => deleteCollection(id)}>
              <Trash2 size={14} /> 정말 지우기
            </SBtn>
          ) : (
            <SBtn variant="ghost" className="text-danger-text" onClick={() => setConfirm(true)}>
              <Trash2 size={14} /> 삭제
            </SBtn>
          ))}
      </div>
      <div>
        <span className="block text-caption text-text-secondary mb-1">장면 {scenes.length}개</span>
        <ul className="rounded-control border border-line divide-y divide-line">
          {scenes.map((sc) => (
            <li key={sc.id} className="px-3 py-2 flex items-center gap-2 text-body text-text">
              <span className="flex-1 truncate">{sc.name}</span>
              <span className="text-micro text-text-tertiary">소스 {sc.sources.length}개</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** 읽은 OBS 장면 모음 파일 */
export interface ObsScenesFile {
  name: string;
  json: unknown;
}

/** 파일 내용이 OBS 장면 모음이면 이름과 함께 (아니면 null) */
export const asObsScenes = (json: unknown, fileName: string): ObsScenesFile | null => {
  if (!isObsCollection(json)) return null;
  const name = (json as { name?: unknown }).name;
  return { name: typeof name === 'string' && name ? name : fileName.replace(/\.json$/i, ''), json };
};

/** OBS 장면 컬렉션 파일(.json) → 새 컬렉션 */
function ObsImport({ onDone }: { onDone: (id: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [raw, setRaw] = useState<ObsScenesFile | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const read = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    setDone('');
    setRaw(null);
    try {
      const scenes = asObsScenes(JSON.parse(await f.text()), f.name);
      if (scenes) setRaw(scenes);
      else setError('OBS 장면 컬렉션 파일이 아니에요. obs-studio › basic › scenes 폴더의 .json 파일을 골라 주세요.');
    } catch {
      setError('파일을 읽지 못했어요. 내용이 JSON이 아니에요.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-title font-bold text-text">OBS 장면 가져오기</h3>
        <p className="mt-1 text-caption text-text-secondary">OBS의 장면·소스·위치·필터·오디오를 새 컬렉션으로 옮겨요. OBS 파일은 바뀌지 않아요.</p>
      </div>
      <div>
        <input ref={file} type="file" accept=".json,application/json" aria-label="OBS 장면 파일" className="hidden" onChange={(e) => void read(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        <SBtn variant="secondary" onClick={() => file.current?.click()}>
          <FileUp size={14} /> OBS 장면 파일 고르기 (.json)
        </SBtn>
        <span className="block mt-1 text-micro text-text-tertiary">
          파일 위치: <code className="font-num">%APPDATA%\obs-studio\basic\scenes</code> (OBS 메뉴 › 장면 모음 › 내보내기로 저장한 파일도 돼요)
        </span>
      </div>
      {error && (
        <p role="alert" className="text-caption text-danger-text">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="flex items-center gap-1.5 text-caption text-success">
          <Check size={14} /> {done}
        </p>
      )}
      {raw && (
        <ObsScenesPreview
          raw={raw}
          onDone={(text, id) => {
            setDone(text);
            setRaw(null);
            onDone(id);
          }}
        />
      )}
    </div>
  );
}

/**
 * OBS 장면 모음 미리보기 + [새 컬렉션으로 가져오기]. 설정 가져오기 창(SettingsFileWindow)에서도 쓴다.
 * canvas: OBS 프로필을 같이 읽어 화면 크기를 이미 아는 경우 (없으면 사용자가 고른다)
 */
export function ObsScenesPreview({ raw, canvas: known, disabled, onDone }: { raw: ObsScenesFile; canvas?: ObsCanvas; disabled?: boolean; onDone: (text: string, collectionId: string) => void }) {
  const [picked, setPicked] = useState('1920x1080');
  const [withAudio, setWithAudio] = useState(true);
  const [withTransition, setWithTransition] = useState(true);
  const [name, setName] = useState(raw.name);
  const canvas = known ? `${known.width}x${known.height}` : picked;
  const result = useMemo(() => {
    const [width, height] = canvas.split('x').map(Number);
    return importObsCollection(raw.json, { width, height });
  }, [raw, canvas]);
  const audioCount = (result.audio.desktop ? 1 : 0) + (result.audio.mic ? 1 : 0) + result.audio.extra.length;

  const apply = () => {
    const col = createCollection(name || result.name, { scenes: result.scenes, activeSceneId: result.activeSceneId });
    const added = withAudio ? mergeImportedAudio(result.audio) : 0;
    if (withTransition && result.transition) setTransition(result.transition);
    onDone(`'${col.name}' 컬렉션으로 가져왔어요. 장면 ${result.stats.scenes}개${withAudio ? ` · 오디오 채널 ${added}개 추가` : ''}`, col.id);
  };

  return (
    <div data-testid="obs-import-preview" className="space-y-4 rounded-[8px] border border-line p-4">
      {!known && (
        <div>
          <span className="block text-caption text-text-secondary mb-1">OBS 화면 크기 (OBS 설정 › 비디오 › 기본 해상도)</span>
          <Seg value={picked} label="OBS 화면 크기" options={CANVAS} onChange={setPicked} />
        </div>
      )}
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          ['장면', result.stats.scenes],
          ['소스', result.stats.sources],
          ['필터', result.stats.filters],
          ['못 옮김', result.stats.skipped],
        ].map(([l, v]) => (
          <div key={l} className="rounded-control bg-surface-raised py-2">
            <div className="font-num text-title font-bold text-text">{v}</div>
            <div className="text-micro text-text-tertiary">{l}</div>
          </div>
        ))}
      </div>
      <div className="text-caption text-text-secondary">
        장면: <span className="text-text">{result.scenes.map((s) => s.name).join(' · ')}</span>
      </div>
      <label className="block">
        <span className="block text-caption text-text-secondary mb-1">새 컬렉션 이름</span>
        <input aria-label="새 컬렉션 이름" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
      </label>
      <div className="flex items-center gap-3">
        <span className="flex-1 text-body text-text">
          오디오 장치도 가져오기 <span className="text-micro text-text-tertiary">({audioCount}개 · 믹서는 모든 컬렉션이 같이 써요)</span>
        </span>
        <Toggle on={withAudio} onChange={setWithAudio} label="오디오 장치도 가져오기" />
      </div>
      {result.transition && (
        <div className="flex items-center gap-3">
          <span className="flex-1 text-body text-text">
            전환 효과도 가져오기 <span className="text-micro text-text-tertiary">({transitionLabel(result.transition)})</span>
          </span>
          <Toggle on={withTransition} onChange={setWithTransition} label="전환 효과도 가져오기" />
        </div>
      )}
      {result.warnings.length > 0 && (
        <div className="rounded-control bg-warning-tint p-3">
          <div className="flex items-center gap-1.5 text-caption font-bold text-warning-text">
            <AlertTriangle size={14} /> 확인해 주세요 ({result.warnings.length})
          </div>
          <ul className="mt-1 list-disc pl-5 space-y-0.5 text-micro text-text-secondary max-h-32 overflow-y-auto">
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      <SBtn variant="primary" disabled={disabled} onClick={apply}>
        새 컬렉션으로 가져오기
      </SBtn>
    </div>
  );
}
