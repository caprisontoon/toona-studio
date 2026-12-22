// 설정 파일 내보내기 · 가져오기 창 (맨 위 메뉴 [파일], 설정 › 일반, 장면 컬렉션 관리에서 연다).
// - 내보내기: 부분을 골라 파일 하나로 저장.
// - 가져오기: 고른 파일이 무엇인지 스스로 알아본다 — 우리 설정 파일 / OBS 프로필(폴더 또는 파일들) / OBS 장면 모음(.json).
// 파일 읽기·적용 규칙은 settingsFile.ts, OBS 쪽은 obsProfile.ts · obsImport.ts.
import { AlertTriangle, Check, Download, FileUp, FolderOpen } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { Toggle } from '../components/ui';
import { SBtn } from './parts';
import { ChildWindow } from './Window';
import { ObsScenesPreview, asObsScenes, type ObsScenesFile } from './CollectionsWindow';
import { downloadJson } from './download';
import { outputsBusy } from './modes';
import { PROFILE_FILES, parseObsProfile, type ObsProfile, type ProfileFile } from './obsProfile';
import { PARTS, applySettingsFile, browserSourceCount, buildSettingsFile, isSettingsFile, readSettingsFile, withoutSecret, type PartId, type SettingsFile } from './settingsFile';
import { setRecord, streamReady, studioStore } from './store';

const close = () => studioStore.set({ settingsFile: null });

export function SettingsFileWindow({ mode, collectionId }: { mode: 'export' | 'import'; collectionId?: string }) {
  return mode === 'export' ? <ExportWindow collectionId={collectionId} /> : <ImportWindow />;
}

// ------------------------------------------------------------------ 공통

/** 부분 고르기 한 줄 */
function PartRow({ label, desc, on, onChange }: { label: string; desc: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <div className="flex-1 min-w-0">
        <div className="text-body font-semibold text-text">{label}</div>
        <div className="text-caption text-text-tertiary">{desc}</div>
      </div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}

function Warnings({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <div className="rounded-control bg-warning-tint p-3">
      <div className="flex items-center gap-1.5 text-caption font-bold text-warning-text">
        <AlertTriangle size={14} /> 확인해 주세요
      </div>
      <ul className="mt-1 list-disc pl-5 space-y-0.5 text-caption text-text-secondary">
        {list.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

const toggle = (list: PartId[], id: PartId, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));

// ------------------------------------------------------------------ 내보내기

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};
/** 윈도우 파일 이름에 못 쓰는 글자는 뺀다 */
const fileSafe = (name: string) => name.replace(/[\\/:*?"<>|]/g, '').trim() || 'scenes';

function ExportWindow({ collectionId }: { collectionId?: string }) {
  const collection = useStore(studioStore, (s) => s.collections.find((c) => c.id === collectionId));
  const [ids, setIds] = useState<PartId[]>(collection ? ['scenes'] : PARTS.map((p) => p.id));
  const browsers = ids.includes('scenes') ? browserSourceCount(collection?.id) : 0;
  const save = () => {
    downloadJson(collection ? `toona-scenes-${fileSafe(collection.name)}.json` : `toona-studio-settings-${today()}.json`, buildSettingsFile(ids, collection?.id));
    close();
  };
  return (
    <ChildWindow
      testId="settings-export"
      title={collection ? '장면 컬렉션 내보내기' : '설정 내보내기'}
      onClose={close}
      width={560}
      height={collection ? 340 : 640}
      footer={
        <>
          <span className="flex-1" />
          <SBtn variant="ghost" onClick={close}>
            취소
          </SBtn>
          <SBtn variant="primary" disabled={!ids.length} onClick={save}>
            <Download size={14} /> 파일로 저장
          </SBtn>
        </>
      }
    >
      <div className="h-full overflow-y-auto p-5 space-y-4">
        {collection ? (
          <p className="text-body text-text">
            <b translate="no">{collection.name}</b> <span>컬렉션의 장면·소스·위치·필터를 파일로 저장해요.</span>
          </p>
        ) : (
          <>
            <p className="text-body text-text-secondary">지금 설정을 파일 하나로 저장해요. 다른 컴퓨터로 옮기거나 백업할 때 쓰세요.</p>
            <div className="rounded-control border border-line divide-y divide-line">
              {PARTS.map((p) => (
                <PartRow key={p.id} label={p.label} desc={p.desc} on={ids.includes(p.id)} onChange={(on) => setIds(toggle(ids, p.id, on))} />
              ))}
            </div>
          </>
        )}
        <p className="text-caption text-text-tertiary">스트림 키와 투네이션 로그인은 안전을 위해 파일에 넣지 않아요. 위젯 설정은 투네이션 계정에 저장돼 있어 로그인하면 따라와요.</p>
        <Warnings list={browsers ? [`브라우저 소스 ${browsers}개의 주소가 파일에 들어가요. 알림창 같은 개인 주소가 있다면 이 파일을 다른 사람에게 주지 마세요.`] : []} />
      </div>
    </ChildWindow>
  );
}

// ------------------------------------------------------------------ 가져오기

/** 고른 파일들에서 알아낸 것 */
interface Picked {
  ours?: SettingsFile;
  profile?: ObsProfile;
  scenes?: ObsScenesFile;
  /** 프로필에 적힌 OBS 화면 크기 (프로필을 먼저 가져온 뒤에도 장면 위치 계산에 쓴다) */
  canvas?: ObsProfile['canvas'];
}

/** 파일들을 읽어 무엇인지 알아본다. 못 쓰는 파일이면 이유 (문자열) */
async function readFiles(files: File[]): Promise<Picked | string> {
  const profileFiles: Partial<Record<ProfileFile, string>> = {};
  const out: Picked = {};
  for (const f of files) {
    if ((PROFILE_FILES as readonly string[]).includes(f.name)) {
      profileFiles[f.name as ProfileFile] = await f.text();
      continue;
    }
    if (!/\.json$/i.test(f.name)) continue;
    let json: unknown;
    try {
      json = JSON.parse(await f.text());
    } catch {
      continue;
    }
    if (isSettingsFile(json)) {
      const ours = readSettingsFile(json);
      if (!ours) return '더 새 버전에서 만든 파일이에요. 프로그램을 업데이트한 뒤 다시 가져와 주세요.';
      out.ours = ours;
    } else out.scenes ??= asObsScenes(json, f.name) ?? undefined;
  }
  out.profile = parseObsProfile(profileFiles) ?? undefined;
  out.canvas = out.profile?.canvas;
  if (out.ours || out.profile || out.scenes) return out;
  return '설정 파일이 아니에요. 투네이션 스튜디오에서 내보낸 파일, OBS 프로필 폴더, OBS 장면 모음(.json) 중에서 골라 주세요.';
}

function ImportWindow() {
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ text: string; notes: string[] } | null>(null);
  // 방송·녹화 중에는 화면 크기·장면이 갑자기 바뀌지 않게 막는다
  const busy = useStore(studioStore, (s) => s.live.state !== 'off' || outputsBusy(s));

  const read = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;
    setDone(null);
    setError('');
    setPicked(null);
    const r = await readFiles(files);
    if (typeof r === 'string') setError(r);
    else setPicked(r);
  };
  /** 하나를 가져온 뒤: 결과를 알리고, 같이 고른 다른 것은 남겨 둔다 */
  const finish = (key: keyof Picked, text: string, notes: string[] = []) => {
    const rest = { ...picked, [key]: undefined };
    setPicked(rest.ours || rest.profile || rest.scenes ? rest : null);
    setDone({ text, notes });
  };

  return (
    <ChildWindow
      testId="settings-import"
      title="설정 가져오기"
      onClose={close}
      width={640}
      height={660}
      footer={
        <>
          <span className="flex-1" />
          <SBtn variant={picked ? 'ghost' : 'primary'} onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="h-full overflow-y-auto p-5 space-y-4">
        <div className="rounded-control border border-line divide-y divide-line">
          <Choice title="투네이션 스튜디오 설정 파일" desc="[설정 내보내기]로 저장한 파일">
            <SBtn variant="secondary" onClick={() => fileInput.current?.click()}>
              <FileUp size={14} /> 파일 고르기
            </SBtn>
          </Choice>
          <Choice title="OBS 프로필" desc="해상도·FPS·비트레이트·인코더·서버·녹화 설정. OBS 메뉴 › 프로필 › 내보내기로 만든 폴더를 고르세요">
            <SBtn variant="secondary" onClick={() => folderInput.current?.click()}>
              <FolderOpen size={14} /> 폴더 고르기
            </SBtn>
          </Choice>
          <Choice title="OBS 장면 모음" desc="장면·소스·필터·오디오. OBS 메뉴 › 장면 모음 › 내보내기로 만든 파일을 고르세요">
            <SBtn variant="secondary" onClick={() => fileInput.current?.click()}>
              <FileUp size={14} /> 파일 고르기
            </SBtn>
          </Choice>
        </div>
        {busy && <Warnings list={['방송·녹화·리플레이 버퍼·가상 카메라를 쓰는 중에는 가져올 수 없어요. 끈 뒤에 가져와 주세요.']} />}
        {error && (
          <p role="alert" className="text-caption text-danger-text">
            {error}
          </p>
        )}
        {done && (
          <div className="space-y-2">
            <p role="status" className="flex items-center gap-1.5 text-body font-semibold text-success">
              <Check size={15} /> {done.text}
            </p>
            <Warnings list={done.notes} />
          </div>
        )}
        {picked?.ours && <OursPreview file={picked.ours} busy={busy} onDone={(notes) => finish('ours', '설정을 가져왔어요.', notes)} />}
        {picked?.profile && <ProfilePreview profile={picked.profile} busy={busy} onDone={(notes) => finish('profile', 'OBS 프로필 설정을 가져왔어요.', notes)} />}
        {picked?.scenes && <ObsScenesPreview key={picked.scenes.name} raw={picked.scenes} canvas={picked.canvas} disabled={busy} onDone={(text) => finish('scenes', text)} />}
        <input ref={fileInput} type="file" multiple accept=".json,.ini" aria-label="설정 파일" className="hidden" onChange={(e) => void read(e.currentTarget)} />
        <input ref={folderInput} type="file" {...{ webkitdirectory: '' }} aria-label="OBS 프로필 폴더" className="hidden" onChange={(e) => void read(e.currentTarget)} />
      </div>
    </ChildWindow>
  );
}

function Choice({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <div className="flex-1 min-w-0">
        <div className="text-body font-semibold text-text">{title}</div>
        <div className="text-caption text-text-tertiary">{desc}</div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** 우리 설정 파일: 들어 있는 부분을 골라 가져오기 */
function OursPreview({ file, busy, onDone }: { file: SettingsFile; busy: boolean; onDone: (notes: string[]) => void }) {
  const has = PARTS.filter((p) => file.parts[p.id]);
  const [ids, setIds] = useState<PartId[]>(has.map((p) => p.id));
  const date = new Date(file.exportedAt);
  const scenes = file.parts.scenes ?? [];
  return (
    <section data-testid="import-ours" className="space-y-3">
      <div className="text-caption text-text-secondary">
        {Number.isNaN(date.getTime()) ? '가져올 것을 고르세요.' : `${date.toLocaleDateString()}에 저장한 파일이에요. 가져올 것을 고르세요.`}
      </div>
      <div className="rounded-control border border-line divide-y divide-line">
        {has.map((p) => (
          <PartRow
            key={p.id}
            label={p.label}
            desc={p.id === 'scenes' ? `컬렉션 ${scenes.length}개 · 장면 ${scenes.reduce((n, c) => n + c.scenes.length, 0)}개를 새 컬렉션으로 더해요 (지금 장면은 그대로)` : '지금 설정이 파일 값으로 바뀌어요'}
            on={ids.includes(p.id)}
            onChange={(on) => setIds(toggle(ids, p.id, on))}
          />
        ))}
      </div>
      <SBtn variant="primary" disabled={busy || !ids.length} onClick={() => onDone(applySettingsFile(file, ids))}>
        고른 설정 가져오기
      </SBtn>
    </section>
  );
}

const ENCODER_NAME = { auto: '자동', nvenc: 'NVIDIA', qsv: 'Intel', amf: 'AMD', x264: 'CPU (x264)' } as const;
const QUALITY_NAME = { high: '높음', higher: '아주 높음', lossless: '무손실' } as const;

/** OBS 프로필: 바뀔 값을 보여 주고 가져오기 */
function ProfilePreview({ profile, busy, onDone }: { profile: ObsProfile; busy: boolean; onDone: (notes: string[]) => void }) {
  const { stream, record } = profile;
  // 이미 넣어 둔 스트림 키가 있으면 덮어쓰지 않는 쪽이 기본
  const [withKey, setWithKey] = useState(() => !streamReady());
  const rows: [string, string | undefined][] = [
    ['해상도', stream.resolution?.replace('x', '×')],
    ['FPS', stream.fps && String(stream.fps)],
    ['비트레이트', stream.bitrate && `${stream.bitrate.toLocaleString()} kbps`],
    ['인코더', stream.encoder && ENCODER_NAME[stream.encoder]],
    ['송출 서버', stream.server && withoutSecret(stream.server)],
    ['녹화 형식', record.format?.toUpperCase()],
    ['녹화 화질', record.quality && QUALITY_NAME[record.quality]],
    ['녹화 폴더', record.folder],
    ['리플레이 길이', record.replaySeconds && `${record.replaySeconds}초`],
    ['녹화 파일 나누기', record.splitMinutes && `${record.splitMinutes}분마다`],
  ].filter((r): r is [string, string] => !!r[1]);
  const apply = () => {
    const now = studioStore.get().stream;
    const useKey = withKey && !!profile.streamKey;
    // 키는 입력 칸에 넣는 것과 같게: 메모리에만 두고, 기억하기가 켜져 있으면 streamKey.ts가 암호화해 저장한다
    studioStore.set({ stream: { ...now, ...stream, ...(useKey ? { method: 'key' as const, key: profile.streamKey } : {}) } });
    setRecord(record);
    onDone(!useKey && stream.server !== undefined && stream.server !== now.server ? ['송출 서버가 바뀌었어요. 설정 › 송출에서 이 서버의 스트림 키인지 확인해 주세요.'] : []);
  };
  return (
    <section data-testid="import-profile" className="space-y-3 rounded-[8px] border border-line p-4">
      <h3 className="text-body font-bold text-text">
        OBS 프로필 <span translate="no">{profile.name}</span>
      </h3>
      <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-body">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-text-secondary">{k}</dt>
            <dd className="min-w-0 break-all text-text">{v}</dd>
          </div>
        ))}
      </dl>
      {profile.streamKey && (
        <div className="flex items-center gap-3 border-t border-line pt-3">
          <span className="flex-1 text-body text-text">
            스트림 키도 가져오기 <span className="text-micro text-text-tertiary">화면에는 보이지 않아요. 지금 넣어 둔 키가 있으면 바뀌어요.</span>
          </span>
          <Toggle on={withKey} onChange={setWithKey} label="스트림 키도 가져오기" />
        </div>
      )}
      <Warnings list={profile.warnings} />
      <SBtn variant="primary" disabled={busy} onClick={apply}>
        이 설정 가져오기
      </SBtn>
    </section>
  );
}
