// 설정 창 (스트림랩스 설정 창 배치: 왼쪽 메뉴 + 오른쪽 내용).
// 투네이션 로그인은 리모컨처럼 여기 [투네이션 연동]에 있다.
import { ChevronDown, ChevronUp, Download, ExternalLink, Lock, LogIn, LogOut, Plus, RefreshCw, Trash2, Upload } from '../../icons';
import * as icons from '../../icons';
import { useEffect, useState, type ReactNode } from 'react';
import { api, settingsStore } from '../../state/app';
import { APP_VERSION } from '../../state/data';
import { useStore } from '../../state/store';
import { useData } from '../../lib/hooks';
import { canUseServer, dataSource, switchDataSource } from '../../lib/dataSource';
import { isProductionHost, parseControllerUrl } from '../../api/toonaServer';
import { desktop, openUrl, type AppInfo, type UpdateStatus } from '../../platform';
import { Confirm, DraftNumber, Toggle } from '../../components/ui';
import { SBtn, Seg, Tag, inputCls } from '../parts';
import { ChildWindow } from '../Window';
import { ChearStream, ChearTab } from './ChearSettings';
import { addChearTarget, pickChearPlatform } from '../chearLink';
import { downloadJson } from '../download';
import { LANGUAGES, isLang } from '../../i18n';
import { captureState, currentActions } from '../shortcuts';
import { FIXED_KEYS, RESERVED, canBeGlobal, comboFromEvent, conflictOf, keyOf, showKey, type HotkeyAction, type HotkeyGroup } from '../hotkeys';
import { CHANNEL_META, bitrateRange, setHotkey, setRecord, sid, studioStore, type SettingsTab, type StreamSettings } from '../store';
import { ChannelDeviceSelect } from '../ChannelWindow';
import { engineStore, hasEngine, setPreviewMode, useDevices, useEngineNotice } from '../engine';
import { ENCODER_LABEL, pickEncoder } from '../engineSpec';
import { addTarget, appendTargets, canRememberKey, forgetStreamKey, forgetTargetKey, removeTarget, setRememberKey, setTargetKey, shiftTarget, streamKeyStore, targetKeys, updateTarget } from '../streamKey';
import { AUDIO_BITRATES, KEY_LABEL, MAX_TARGETS, PROTOCOL_LABEL, exportTargets, importTargets, minKeyLength, serverHasSecret, serverProblem, sharesMainEncoder, targetLabel, type StreamTarget, type TargetEncoder, type TargetProtocol } from '../streamTargets';
import { addRule, removeRule, setSceneRules, testRule, updateRule } from '../donationScenes';
import { MAX_RULES, RULE_KINDS, RULE_SECONDS, secondsLabel, type RuleKind, type SceneRule } from '../sceneRules';
import type { Scene } from '../store';

const TABS: { id: SettingsTab; icon: icons.LucideIcon; label: string }[] = [
  { id: 'general', icon: icons.Settings, label: '일반' },
  { id: 'toonation', icon: icons.Bell, label: '투네이션 연동' },
  { id: 'chear', icon: icons.Heart, label: '치어 연동' },
  { id: 'stream', icon: icons.Radio, label: '송출' },
  { id: 'output', icon: icons.Film, label: '출력' },
  { id: 'video', icon: icons.Monitor, label: '비디오' },
  { id: 'audio', icon: icons.Volume2, label: '오디오' },
  { id: 'hotkeys', icon: icons.KeyRound, label: '단축키' },
  { id: 'donationScenes', icon: icons.Clapperboard, label: '후원 장면 전환' },
  { id: 'appearance', icon: icons.Type, label: '모양' },
  { id: 'update', icon: icons.RefreshCw, label: '업데이트' },
  { id: 'about', icon: icons.Info, label: '프로그램 정보' },
];

export function SettingsWindow({ tab }: { tab: SettingsTab }) {
  const close = () => studioStore.set({ settingsTab: null });
  const title = TABS.find((t) => t.id === tab)?.label ?? '설정';
  return (
    <ChildWindow testId="settings" title="설정" onClose={close} width={900} height={640} footer={<><span className="flex-1" /><SBtn variant="primary" onClick={close}>닫기</SBtn></>}>
      <div className="h-full flex">
        <nav aria-label="설정 메뉴" className="w-[200px] shrink-0 border-r border-line bg-surface py-2 overflow-y-auto">
          {TABS.map((t) => (
            <button
              key={t.id}
              aria-current={t.id === tab ? 'page' : undefined}
              onClick={() => studioStore.set({ settingsTab: t.id })}
              className={`w-full h-10 px-3.5 flex items-center gap-2.5 text-left text-body ${t.id === tab ? 'bg-surface-raised font-bold text-text shadow-[inset_-2px_0_0_rgb(var(--brand))]' : 'text-text-secondary hover:bg-surface-raised/60 hover:text-text'}`}
            >
              <t.icon size={18} /> {t.label}
            </button>
          ))}
        </nav>
        <div className="flex-1 min-w-0 overflow-y-auto px-6 py-5">
          <h2 className="mb-4 text-[1.125rem] font-bold text-text">{title}</h2>
          <div className="max-w-[600px]">
            {tab === 'general' ? <General /> : tab === 'toonation' ? <Toonation /> : tab === 'chear' ? <ChearTab /> : tab === 'stream' ? <Stream /> : tab === 'output' ? <Output /> : tab === 'video' ? <Video /> : tab === 'audio' ? <Audio /> : tab === 'hotkeys' ? <Hotkeys /> : tab === 'donationScenes' ? <DonationScenes /> : tab === 'appearance' ? <Appearance /> : tab === 'update' ? <Update /> : <About />}
          </div>
        </div>
      </div>
    </ChildWindow>
  );
}

// ------------------------------------------------------------------ 공통 줄

function Row({ label, desc, children }: { label: ReactNode; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 py-3 border-b border-line-subtle">
      <div className="flex-1 min-w-0">
        <div className="text-body font-semibold text-text">{label}</div>
        {desc && <div className="mt-0.5 text-caption text-text-tertiary">{desc}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-4 rounded-control bg-surface-raised border border-line px-3 py-2 text-caption text-text-secondary leading-relaxed">{children}</p>;
}

const setStream = (patch: Partial<StreamSettings>) => studioStore.set((s) => ({ stream: { ...s.stream, ...patch } }));

// ------------------------------------------------------------------ 일반

function General() {
  const panelCount = useStore(studioStore, (s) => Object.keys(s.panels).length);
  const [reset, setReset] = useState(false);
  const language = useStore(settingsStore, (s) => s.language);
  return (
    <div>
      <Row label="언어" desc="화면에 보이는 글자의 언어예요. 장면 이름·후원 메시지처럼 직접 입력한 내용은 바뀌지 않아요.">
        <select aria-label="언어" value={language} onChange={(e) => isLang(e.target.value) && settingsStore.set({ language: e.target.value })} className={`${inputCls} w-44`}>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id} lang={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label="방송 중에 창을 닫을 때 확인" desc="방송 중에 X를 누르면 방송을 끝내고 닫을지 먼저 물어봐요.">
        <Tag tone="success">항상 켜짐</Tag>
      </Row>
      <Row label="시작 안내" desc="투네이션 로그인 → 장면 고르기 → 스트림 키 넣기 순서로 안내해요.">
        <SBtn size="sm" onClick={() => studioStore.set({ settingsTab: null, onboarding: true })}>
          시작 안내 다시 보기
        </SBtn>
      </Row>
      <Row label="편집기 배치" desc={`지금 기능 창 ${panelCount}개 · 맨 위 메뉴 [기능 창(독)]이나 [레이아웃]에서 켜고 끄고, 편집기에서 끌어 옮겨요.`}>
        <SBtn size="sm" onClick={() => studioStore.set({ settingsTab: null, page: 'layout' })}>레이아웃 열기</SBtn>
      </Row>
      <Row label="설정 파일" desc="장면·송출·오디오·단축키를 파일로 내보내고 다시 가져와요. OBS 설정 파일도 가져올 수 있어요.">
        <span className="flex gap-1.5">
          <SBtn size="sm" onClick={() => studioStore.set({ settingsTab: null, settingsFile: { mode: 'export' } })}>
            내보내기
          </SBtn>
          <SBtn size="sm" onClick={() => studioStore.set({ settingsTab: null, settingsFile: { mode: 'import' } })}>
            가져오기
          </SBtn>
        </span>
      </Row>
      <Row label="장면·소스 처음 상태로" desc="장면·소스·오디오·위젯 설정을 처음 상태로 되돌려요. 투네이션 계정 설정은 그대로예요.">
        <SBtn size="sm" variant="secondary" onClick={() => setReset(true)}>
          처음 상태로
        </SBtn>
      </Row>
      <Note>장면·소스·편집기 배치는 이 PC에 저장돼요. 스트림 키는 기억하기를 켰을 때만 윈도우 보안 저장소에 암호화해 저장해요.</Note>
      {reset && (
        <Confirm
          danger
          message="장면·소스를 처음 상태로 되돌릴까요?"
          note="되돌린 뒤에는 다시 살릴 수 없어요."
          confirmLabel="처음 상태로"
          onCancel={() => setReset(false)}
          onConfirm={() => {
            try {
              localStorage.removeItem('toona.studio');
            } catch {
              /* noop */
            }
            location.reload();
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 투네이션 연동 (로그인)

function Toonation() {
  const user = useData((d) => d.session.user);
  const phase = useData((d) => d.session.phase);
  const live = useData((d) => d.live);
  const [logout, setLogout] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const loggedIn = phase === 'ready' && !!user;
  const login = async () => {
    setBusy(true);
    setMsg(null);
    // 서버 연동: 투네이션 웹 로그인 창 (캡차·SNS 로그인은 웹페이지가 처리한다). 예시 데이터: 바로 들어간다
    const r = dataSource === 'server' ? await api.serverLogin('web') : await api.loginWithSns('예시 계정');
    setBusy(false);
    if (!r.ok) setMsg({ tone: 'error', text: 'error' in r ? r.error : '로그인하지 못했어요.' });
  };
  const status = !loggedIn
    ? { dot: 'bg-text-tertiary', text: '로그인 전' }
    : dataSource === 'mock'
      ? { dot: 'bg-warning', text: '예시 데이터로 체험 중' }
      : live.state === 'connected'
        ? { dot: 'bg-live', text: `실시간 연결됨 · 받은 후원 ${live.received}건` }
        : live.state === 'connecting'
          ? { dot: 'bg-warning', text: '실시간 연결 중…' }
          : live.state === 'error'
            ? { dot: 'bg-danger', text: live.message }
            : { dot: 'bg-text-tertiary', text: '실시간 연결 안 됨' };
  return (
    <div className="space-y-5">
      <div className="rounded-card border border-line bg-surface px-4 py-4 flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 shrink-0 rounded-pill ${status.dot}`} />
            <span className="text-body font-bold text-text break-all">{loggedIn ? user!.nickname : '투네이션 계정에 로그인하세요'}</span>
          </div>
          <p className="mt-1 text-caption text-text-secondary break-all">{loggedIn ? `${user!.loginMethod} · ${status.text}` : '로그인하면 내 위젯이 자동으로 연결되고 위젯에 내 후원이 보여요.'}</p>
        </div>
        {loggedIn ? (
          <SBtn variant="secondary" onClick={() => setLogout(true)}>
            <LogOut size={14} /> 로그아웃
          </SBtn>
        ) : (
          <SBtn variant="primary" size="lg" disabled={busy} onClick={() => void login()} data-testid="login">
            <LogIn size={15} /> {busy ? '로그인 창 여는 중…' : '투네이션 로그인'}
          </SBtn>
        )}
      </div>
      {msg && <p className={`text-caption break-all ${msg.tone === 'error' ? 'text-danger' : 'text-text-secondary'}`}>{msg.text}</p>}
      {dataSource === 'server' ? <ServerSection loggedIn={loggedIn} /> : <MockSection />}
      {logout && (
        <Confirm
          confirmLabel="로그아웃"
          message="투네이션 계정에서 로그아웃할까요?"
          note="장면·소스는 그대로 남아요. 위젯은 다시 로그인하면 연결돼요."
          onCancel={() => setLogout(false)}
          onConfirm={() => {
            setLogout(false);
            api.logout();
          }}
        />
      )}
    </div>
  );
}

function MockSection() {
  return (
    <div className="rounded-card border border-warning-line bg-warning-tint px-4 py-3 space-y-2">
      <p className="text-body font-semibold text-text">지금은 예시 데이터로 보고 있어요</p>
      <p className="text-caption text-text-secondary">후원·위젯 내용이 실제 계정이 아닌 예시예요.{canUseServer ? ' 투네이션 서버(기본: 개발 서버 dev.toon.at)로 바꾸면 내 계정으로 로그인해요.' : ' 설치형 프로그램에서 투네이션 서버로 로그인할 수 있어요.'}</p>
      {canUseServer && (
        <SBtn size="sm" variant="primary" onClick={() => switchDataSource('server')}>
          투네이션 서버로 전환
        </SBtn>
      )}
    </div>
  );
}

/** 서버 주소·웹 리모컨 주소 연결·연동 기록 (리모컨 설정 > 투네이션 연동과 같다) */
function ServerSection({ loggedIn }: { loggedIn: boolean }) {
  const [host, setHost] = useState('');
  const [ws, setWs] = useState('');
  const [apiHost, setApiHost] = useState('');
  const [apiDefault, setApiDefault] = useState('');
  const [initial, setInitial] = useState({ host: '', ws: '', api: '' });
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    void desktop?.server.info().then((i) => {
      setHost(i.host);
      setWs(i.wsBase);
      setApiHost(i.apiHost);
      setApiDefault(i.apiDefault);
      setInitial({ host: i.host, ws: i.wsBase, api: i.apiHost });
    });
  }, []);
  const save = async () => {
    try {
      const info = await desktop!.server.configure(host, ws, apiHost);
      if (info.host !== initial.host) return location.reload();
      setInitial({ host: info.host, ws: info.wsBase, api: info.apiHost });
      setMsg({ tone: 'ok', text: '저장했어요. 실시간 연결을 다시 시작해요.' });
      await desktop!.server.disconnect();
      void desktop!.server.connect();
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    }
  };
  const exportLog = async () => {
    const r = await desktop!.server.exportLog();
    if (r.ok) setMsg({ tone: 'ok', text: `연동 기록을 저장했어요: ${r.path}` });
  };
  // 직원용: 위젯 API 분석 창 (개발 서버 대시보드의 요청을 기록 → 위젯 설정 동기화에 쓸 주소를 알아낸다)
  const [probing, setProbing] = useState<'widget' | 'chear' | null>(null);
  const probe = async (what: 'widget' | 'chear') => {
    const open = () => (what === 'chear' ? desktop!.server.chearProbe() : desktop!.server.widgetProbe());
    // 이미 열려 있으면 앞으로 꺼내기만 한다 (최소화·다른 창 뒤에 숨은 경우)
    if (probing) {
      const r = await open();
      if (!r.ok) setMsg({ tone: 'ok', text: r.error });
      return;
    }
    setProbing(what);
    setMsg({
      tone: 'ok',
      text: what === 'chear' ? '분석 창을 열었어요. 치어에 로그인하고 스튜디오 화면을 하나씩 연 뒤 창을 닫아 주세요.' : '분석 창을 열었어요. 위젯 설정 화면에서 값을 하나씩 바꾸고 저장한 뒤 창을 닫아 주세요.',
    });
    const r = await open();
    setProbing(null);
    if (!r.ok) setMsg({ tone: 'error', text: r.error });
    else if (r.path) setMsg({ tone: 'ok', text: `분석 기록 ${r.count}건을 저장했어요: ${r.path}` });
    else setMsg(null);
  };
  return (
    <div className="space-y-4">
      <label className="block">
        <span className="block text-caption font-semibold text-text-secondary mb-1">서버 주소</span>
        <input aria-label="서버 주소" className={inputCls} value={host} onChange={(e) => setHost(e.target.value)} placeholder="https://dev.toon.at" />
        {host && isProductionHost(host) && <span className="block mt-1 text-micro font-semibold text-danger">운영 서버예요. 일시정지·볼륨 같은 조작이 실제 방송에 바로 반영돼요.</span>}
      </label>
      {!loggedIn && <ControllerConnect />}
      <button onClick={() => setMore((v) => !v)} className="text-caption font-semibold text-link">
        {more ? '고급 설정 접기' : '고급 설정 (웹소켓·통합 API 주소)'}
      </button>
      {more && (
        <div className="space-y-4">
          <label className="block">
            <span className="block text-caption font-semibold text-text-secondary mb-1">웹소켓 주소 (비우면 자동으로 찾아요)</span>
            <input aria-label="웹소켓 주소" className={inputCls} value={ws} onChange={(e) => setWs(e.target.value)} placeholder="wss://…" />
          </label>
          <label className="block">
            <span className="block text-caption font-semibold text-text-secondary mb-1">통합 API 주소 (비우면 {apiDefault || '자동'})</span>
            <input aria-label="통합 API 주소" className={inputCls} value={apiHost} onChange={(e) => setApiHost(e.target.value)} placeholder={apiDefault} />
          </label>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <SBtn size="sm" variant="primary" disabled={host === initial.host && ws === initial.ws && apiHost === initial.api} onClick={() => void save()}>
          저장
        </SBtn>
        <SBtn size="sm" disabled={!loggedIn} onClick={() => void api.serverReload()}>
          <RefreshCw size={13} /> 서버에서 다시 받기
        </SBtn>
        <SBtn size="sm" onClick={() => void exportLog()}>
          연동 기록 저장
        </SBtn>
        <SBtn size="sm" variant="ghost" onClick={() => switchDataSource('mock')}>
          예시 데이터로 체험
        </SBtn>
      </div>
      {msg && <p className={`text-caption break-all ${msg.tone === 'error' ? 'text-danger' : 'text-text-secondary'}`}>{msg.text}</p>}
      {!isProductionHost(initial.host || host) && (
        <div className="rounded-control border border-line bg-surface-sunken/50 p-3 space-y-2">
          <p className="text-caption font-semibold text-text">직원용 · 위젯 API 분석</p>
          <p className="text-caption text-text-secondary break-keep">
            개발 서버의 크리에이터 대시보드를 앱 안에서 열고, 위젯 설정을 받고 저장하는 요청을 기록해요. 위젯 설정 화면마다 값을 하나 바꿔 저장한 뒤 창을 닫으면 기록 파일을 저장해요.
            알림창 해시·토큰·쿠키는 가려서 저장해요.
          </p>
          <SBtn size="sm" disabled={!loggedIn || probing === 'chear'} onClick={() => void probe('widget')}>
            {probing === 'widget' ? '분석 창 다시 보기' : '위젯 API 분석 창 열기'}
          </SBtn>
          <p className="pt-2 text-caption font-semibold text-text">직원용 · 치어 API 분석</p>
          <p className="text-caption text-text-secondary break-keep">
            치어 개발 서버를 앱 안에서 열고, 채널 정보와 송출 설정을 받는 요청을 기록해요. 로그인한 뒤 치어 스튜디오의 방송 설정·위젯 화면을 하나씩 열고 창을 닫으면 기록 파일을 저장해요. 스트림 키·연동키·로그인
            정보는 가려서 저장해요.
          </p>
          <SBtn size="sm" disabled={probing === 'widget'} onClick={() => void probe('chear')}>
            {probing === 'chear' ? '분석 창 다시 보기' : '치어 API 분석 창 열기'}
          </SBtn>
        </div>
      )}
      <ul className="text-caption text-text-tertiary space-y-1 list-disc pl-4">
        <li>로그인하면 위젯의 후원 알림이 실제 계정으로 동작해요.</li>
        <li>계정 연결이 확인된 위젯은 설정이 투네이션 계정과 자동으로 맞춰지고, 나머지 위젯은 이 PC에 저장해요. 위젯 설정 창 아래에서 상태를 볼 수 있어요.</li>
        <li>화면이 이상하면 [연동 기록 저장]으로 만든 파일을 전달해 주세요. 알림창 해시·토큰은 가려서 저장돼요.</li>
      </ul>
    </div>
  );
}

/** 웹 리모컨 주소(…/widget/controller/<해시>)로 바로 연결 */
function ControllerConnect() {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = parseControllerUrl(url);
  const connect = async () => {
    setBusy(true);
    setError(null);
    const r = await api.serverLogin('controller', url);
    setBusy(false);
    if (r.ok) setUrl('');
    else setError(r.error);
  };
  return (
    <div>
      <span className="block text-caption font-semibold text-text-secondary mb-1">또는 웹 리모컨 주소로 연결</span>
      <div className="flex gap-2">
        <input aria-label="웹 리모컨 주소" type="password" autoComplete="off" className={`${inputCls} flex-1`} placeholder="https://…/widget/controller/…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <SBtn variant="secondary" disabled={!c || busy} onClick={() => void connect()}>
          {busy ? '연결 중…' : '연결'}
        </SBtn>
      </div>
      <p className={`mt-1 text-micro ${url.trim() && !c ? 'text-danger' : c && isProductionHost(c.host) ? 'text-danger font-semibold' : 'text-text-tertiary'}`}>
        {!url.trim() ? '이 주소는 비밀번호처럼 다뤄 주세요. 화면에 보이지 않게 가려서 받아요.' : !c ? '…/widget/controller/… 형식의 주소가 아니에요.' : isProductionHost(c.host) ? '운영 서버 주소예요. 조작이 실제 방송에 바로 반영돼요.' : `서버: ${new URL(c.host).host}`}
      </p>
      {error && <p className="mt-1 text-caption text-danger">{error}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ 송출

function Stream() {
  const engineNotice = useEngineNotice();
  const s = useStore(studioStore, (x) => x.stream);
  const live = useStore(studioStore, (x) => x.live.state !== 'off');
  const keyStoreOk = useStore(streamKeyStore, (x) => x.available);
  // 저장된 키가 있고 새로 넣는 중이 아니면 "저장된 키 사용 중"으로 보여 준다 (키 자체는 화면에 오지 않는다)
  const [editingKey, setEditingKey] = useState(false);
  const showSaved = s.keySaved && !s.key && !editingKey;
  return (
    <div>
      <Row label="방송 플랫폼">
        <Seg label="방송 플랫폼" value={s.platform} options={[['youtube', '유튜브'], ['chear', '치어'], ['custom', '직접 입력']]} disabled={live ? ['youtube', 'chear', 'custom'] : []} onChange={(platform) => platform === 'chear' ? pickChearPlatform() : setStream({ platform, server: platform === 'youtube' ? 'rtmp://a.rtmp.youtube.com/live2' : s.server })} />
      </Row>
      {s.platform === 'chear' ? <div className="py-3 border-b border-line-subtle"><ChearStream /></div> : <div className="py-3 border-b border-line-subtle space-y-3">
        <label className="block">
          <span className="block text-body font-semibold text-text mb-1">서버 주소</span>
          <input aria-label="서버 주소" disabled={live || s.platform === 'youtube'} className={inputCls} value={s.server} onChange={(e) => setStream({ server: e.target.value })} placeholder="rtmp://…" />
        </label>
        <div>
          <span className="block text-body font-semibold text-text mb-1">스트림 키</span>
          {showSaved ? (
            <div className="flex items-center gap-2">
              <div data-testid="saved-key" className={`${inputCls} flex items-center gap-2 text-text-secondary`}>
                <Lock size={13} className="shrink-0" /> 저장된 스트림 키를 써요 <span className="font-num tracking-widest">••••••••</span>
              </div>
              <SBtn size="sm" disabled={live} onClick={() => setEditingKey(true)}>
                바꾸기
              </SBtn>
              <SBtn size="sm" disabled={live} onClick={forgetStreamKey}>
                지우기
              </SBtn>
            </div>
          ) : (
            <input
              aria-label="스트림 키"
              type="password"
              autoComplete="off"
              autoFocus={editingKey}
              disabled={live}
              className={inputCls}
              value={s.key}
              onChange={(e) => setStream({ key: e.target.value, method: 'key' })}
              onBlur={() => !s.key && setEditingKey(false)}
              placeholder={s.keySaved ? '새 스트림 키 (비워 두면 저장된 키를 써요)' : '방송 플랫폼에서 복사한 스트림 키'}
            />
          )}
          {canRememberKey ? (
            <div className="mt-2 flex items-start gap-2">
              <Toggle size="sm" label="스트림 키 기억하기" on={s.rememberKey && keyStoreOk} disabled={!keyStoreOk || live} onChange={setRememberKey} />
              <div className="min-w-0">
                <div className="text-caption font-semibold text-text">이 PC에 기억하기</div>
                <div className="text-micro text-text-tertiary">
                  {!keyStoreOk
                    ? '이 PC에서는 암호화 저장을 쓸 수 없어 기억하지 않아요. 프로그램을 닫으면 지워져요.'
                    : s.rememberKey
                      ? '윈도우 보안 저장소로 암호화해 이 PC의 내 윈도우 계정에만 저장해요. 다른 사람과 같이 쓰는 PC라면 꺼 주세요.'
                      : '저장하지 않아요. 프로그램을 닫으면 지워져요.'}
                </div>
              </div>
            </div>
          ) : (
            <span className="block mt-1 text-micro text-text-tertiary">웹 화면에서는 저장하지 않아요. 화면을 닫으면 지워져요.</span>
          )}
        </div>
        {s.platform === 'youtube' && (
          <button onClick={() => openUrl('https://studio.youtube.com/channel/UC/livestreaming')} className="inline-flex items-center gap-1 text-caption font-semibold text-link">
            유튜브 스튜디오에서 스트림 키 복사 <ExternalLink size={12} />
          </button>
        )}
      </div>}
      <Targets />
      {engineNotice && <Note>{engineNotice}</Note>}
    </div>
  );
}

/** 함께 송출(다중 송출): 기본 송출과 같이 보낼 곳 (여러 플랫폼, 세로 화면) */
function Targets() {
  const targets = useStore(studioStore, (x) => x.stream.targets);
  const dual = useStore(studioStore, (x) => x.dualOutput);
  const status = useStore(studioStore, (x) => x.targetStatus);
  // 치어 스트림 키는 하나라 기본 송출과 함께 송출 중 한 곳에서만 쓴다
  const mainChear = useStore(studioStore, (x) => x.stream.platform === 'chear');
  const [importing, setImporting] = useState(false);
  const exportFile = () => {
    downloadJson('toona-stream-targets.json', exportTargets(targets));
    api.toast('함께 송출 설정을 파일로 내보냈어요. 스트림 키는 넣지 않았어요.');
  };
  const importFile = (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    void file
      .text()
      .then((text) => {
        const list = importTargets(text, () => sid('t'));
        if (!list) return api.toast('함께 송출 설정 파일이 아니에요.', 'error', 5000);
        const n = appendTargets(list);
        api.toast(n < list.length ? `${n}곳을 더했어요 (최대 ${MAX_TARGETS}곳). 스트림 키는 다시 넣어 주세요.` : `${n}곳을 더했어요. 스트림 키는 다시 넣어 주세요.`, n ? 'info' : 'error', 6000);
      })
      .finally(() => setImporting(false));
  };
  return (
    <div className="pt-6">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-body font-bold text-text">함께 송출 (다중 송출)</div>
          <div className="text-caption text-text-tertiary">위 방송과 같이 다른 플랫폼에도 보내요. 곳마다 따로 켜고 끌 수 있어요 (편집기 › 다중 송출 기능 창). 세로 화면은 [가로/세로 모드]의 세로 화면을 보내요.</div>
        </div>
        <label className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-control text-caption font-semibold cursor-pointer text-text-secondary hover:bg-surface-raised ${importing || targets.length >= MAX_TARGETS ? 'opacity-50 pointer-events-none' : ''}`} title="내보낸 설정 파일에서 대상을 더해요">
          <Upload size={13} /> 가져오기
          <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => (importFile(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
        <SBtn size="sm" variant="ghost" disabled={!targets.length} onClick={exportFile} title="스트림 키를 뺀 설정을 파일로 저장해요">
          <Download size={13} /> 내보내기
        </SBtn>
        {!mainChear && !targets.some((t) => t.chear) && (
          <SBtn size="sm" variant="secondary" disabled={targets.length >= MAX_TARGETS} onClick={addChearTarget}>
            <Plus size={14} /> 치어
          </SBtn>
        )}
        <SBtn size="sm" variant="secondary" disabled={targets.length >= MAX_TARGETS} onClick={addTarget}>
          <Plus size={14} /> 추가
        </SBtn>
      </div>
      {targets.length === 0 ? (
        <div className="mt-3 rounded-control border border-dashed border-line-control px-3 py-4 text-caption text-text-tertiary text-center">함께 보낼 곳이 없어요. [추가]를 눌러 서버 주소와 스트림 키를 넣으세요 (최대 {MAX_TARGETS}곳).</div>
      ) : (
        <div className="mt-3 space-y-2">
          {targets.map((t, i) => (
            <TargetCard key={t.id} t={t} i={i} n={targets.length} dual={dual} on={(status[t.id]?.state ?? 'off') !== 'off'} />
          ))}
        </div>
      )}
      {targets.length > 0 && <Note>가로 화면 + [기본 송출과 같게]인 곳은 기본 송출의 압축을 같이 써서 컴퓨터가 덜 바빠요. 세로 화면·[따로 정하기]·WHIP는 따로 압축해요. 녹화는 가로 화면만 해요.</Note>}
    </div>
  );
}

function TargetCard({ t, i, n, dual, on }: { t: StreamTarget; i: number; n: number; dual: boolean; on: boolean }) {
  const key = useStore(targetKeys, (k) => k[t.id] ?? '');
  const keyStoreOk = useStore(streamKeyStore, (x) => x.available);
  const remember = useStore(studioStore, (x) => x.stream.rememberKey);
  const label = targetLabel(t, i);
  const bad = t.server.trim() !== '' ? serverProblem(t.protocol, t.server) : null;
  const shares = sharesMainEncoder({ canvas: t.canvas, protocol: t.protocol, video: t.video.mode === 'custom' ? t.video : null });
  const up = (patch: Parameters<typeof updateTarget>[1]) => updateTarget(t.id, patch);
  const iconBtn = 'w-7 h-7 rounded-control flex items-center justify-center text-text-tertiary hover:text-text hover:bg-surface disabled:opacity-30';
  return (
    <div data-testid="stream-target" className={`rounded-control border border-line bg-surface-raised p-3 space-y-2 ${t.enabled ? '' : 'opacity-60'}`}>
      <div className="flex items-center gap-2">
        <Toggle size="sm" label={`${label} 켜기`} on={t.enabled} onChange={(enabled) => up({ enabled })} />
        <input aria-label={`함께 송출 ${i + 1} 이름`} translate="no" disabled={on} className={`${inputCls} h-8 flex-1 min-w-0`} value={t.name} placeholder={`함께 송출 ${i + 1} (예: 다른 플랫폼, 세로 쇼츠)`} onChange={(e) => up({ name: e.target.value })} />
        <Seg label={`${label} 화면`} value={t.canvas} options={[['horizontal', '가로'], ['vertical', '세로']]} disabled={on ? ['horizontal', 'vertical'] : []} onChange={(canvas) => up({ canvas })} />
        <button aria-label={`${label} 위로`} title="위로" disabled={i === 0} onClick={() => shiftTarget(t.id, -1)} className={iconBtn}>
          <ChevronUp size={14} />
        </button>
        <button aria-label={`${label} 아래로`} title="아래로" disabled={i === n - 1} onClick={() => shiftTarget(t.id, 1)} className={iconBtn}>
          <ChevronDown size={14} />
        </button>
        <button aria-label={`${label} 지우기`} title={on ? '나가는 중에는 지울 수 없어요' : '지우기'} disabled={on} onClick={() => removeTarget(t.id)} className={`${iconBtn} hover:text-danger-text`}>
          <Trash2 size={14} />
        </button>
      </div>
      {t.chear ? (
        <ChearTargetNote ready={t.keySaved} />
      ) : (
      <div className="grid grid-cols-[9rem_1fr_1fr] gap-2">
        <select aria-label={`${label} 보내는 방식`} disabled={on} value={t.protocol} onChange={(e) => up({ protocol: e.target.value as TargetProtocol })} className={`${inputCls} h-8`}>
          {(Object.keys(PROTOCOL_LABEL) as TargetProtocol[]).map((p) => (
            <option key={p} value={p}>
              {PROTOCOL_LABEL[p]}
            </option>
          ))}
        </select>
        <input aria-label={`${label} 서버 주소`} disabled={on} className={`${inputCls} h-8 ${bad ? 'border-danger' : ''}`} value={t.server} placeholder={SERVER_HINT[t.protocol]} onChange={(e) => up({ server: e.target.value })} />
        {t.keySaved && !key ? (
          <div className={`${inputCls} h-8 flex items-center gap-2 text-text-secondary`}>
            <Lock size={12} className="shrink-0" /> <span className="flex-1 truncate">기억해 둔 키를 써요</span>
            <button disabled={on} onClick={() => forgetTargetKey(t.id)} className="text-micro font-semibold text-link disabled:opacity-40">
              지우기
            </button>
          </div>
        ) : (
          <input aria-label={`${label} ${KEY_LABEL[t.protocol]}`} type="password" autoComplete="off" disabled={on} className={`${inputCls} h-8`} value={key} placeholder={KEY_LABEL[t.protocol]} onChange={(e) => setTargetKey(t.id, e.target.value)} />
        )}
      </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-caption text-text-secondary">
        <label className="inline-flex items-center gap-1.5">
          <Toggle size="sm" label={`${label} 라이브 하기와 같이 시작`} on={t.syncStart} onChange={(syncStart) => up({ syncStart })} /> [라이브 하기]와 같이 시작
        </label>
        <label className="inline-flex items-center gap-1.5">
          <Toggle size="sm" label={`${label} 기본 송출과 같이 멈춤`} on={t.syncStop} onChange={(syncStop) => up({ syncStop })} /> 기본 송출이 멈추면 같이 멈춤
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-caption text-text-secondary">
        <span className="shrink-0">화질</span>
        <div className="w-60 shrink-0">
          <Seg label={`${label} 화질`} value={t.video.mode} options={[['same', '기본 송출과 같게'], ['custom', '따로 정하기']]} disabled={on ? ['same', 'custom'] : []} onChange={(mode) => up({ video: { ...t.video, mode } })} />
        </div>
        {t.video.mode === 'custom' && (
          <>
            <select aria-label={`${label} 인코더`} disabled={on} value={t.video.encoder} onChange={(e) => up({ video: { ...t.video, encoder: e.target.value as TargetEncoder } })} className={`${inputCls} h-8 !w-40`}>
              <option value="auto">자동 (추천)</option>
              <option value="qsv">인텔 QuickSync</option>
              <option value="nvenc">NVIDIA NVENC</option>
              <option value="amf">AMD AMF</option>
              <option value="x264">소프트웨어 (x264)</option>
            </select>
            <span className="relative block w-32 shrink-0">
              <DraftNumber aria-label={`${label} 비트레이트`} disabled={on} className={`${inputCls} h-8 w-full pr-12`} value={t.video.bitrate} min={500} max={50000} onCommit={(bitrate) => up({ video: { ...t.video, bitrate } })} />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-micro text-text-tertiary">kbps</span>
            </span>
          </>
        )}
        {!shares && (
          <>
            <span className="shrink-0 ml-2">소리</span>
            <select aria-label={`${label} 소리 비트레이트`} disabled={on} value={t.audioBitrate} onChange={(e) => up({ audioBitrate: Number(e.target.value) })} className={`${inputCls} h-8 !w-28`}>
              {AUDIO_BITRATES.map((b) => (
                <option key={b} value={b}>
                  {b} kbps
                </option>
              ))}
            </select>
          </>
        )}
        {shares && <span className="text-micro text-text-tertiary">기본 송출의 압축을 같이 써요 (소리도 같게)</span>}
      </div>
      {(bad || (t.canvas === 'vertical' && !dual)) && <div className="text-micro text-danger-text">{bad ?? '세로 화면은 위쪽 메뉴의 [가로/세로 모드]를 켜야 보내요.'}</div>}
      {serverHasSecret(t.server) && <div className="text-micro text-warning-text">서버 주소에 비밀번호가 들어 있어요. 주소는 이 PC에 그대로 저장되니 다른 사람과 설정을 나눌 때 조심하세요.</div>}
      {on && <div className="text-micro text-text-tertiary">나가는 중에는 주소·키·화질을 바꿀 수 없어요. 멈춘 뒤 바꾸면 다음에 시작할 때 써요.</div>}
      {!t.keySaved && key.trim().length >= minKeyLength(t.protocol) && (
        <div className="text-micro text-text-tertiary">{canRememberKey && keyStoreOk && remember ? '이 키는 위의 [이 PC에 기억하기]를 따라 암호화해 기억해요.' : '이 키는 저장하지 않아요. 프로그램을 닫으면 지워져요.'}</div>
      )}
    </div>
  );
}

/** 치어 대상: 주소·키 칸 대신 연결 상태 */
function ChearTargetNote({ ready }: { ready: boolean }) {
  const mainChear = useStore(studioStore, (x) => x.stream.platform === 'chear');
  if (mainChear) return <p className="text-caption text-warning-text">기본 송출이 이미 치어라 여기서는 보내지 않아요.</p>;
  return (
    <div className="flex items-center gap-2 text-caption text-text-secondary">
      {ready ? <Tag tone="success">연결됨</Tag> : <Tag tone="danger">연결 필요</Tag>}
      <span className="flex-1">{ready ? '서버 주소와 스트림 키는 연결한 치어 계정에서 자동으로 받아요.' : '치어 계정을 연결해야 보낼 수 있어요.'}</span>
      {!ready && (
        <SBtn size="sm" onClick={() => studioStore.set({ settingsTab: 'chear' })}>
          치어 연동
        </SBtn>
      )}
    </div>
  );
}

const SERVER_HINT: Record<TargetProtocol, string> = { rtmp: 'rtmp://… (플랫폼 방송 설정에서 복사)', srt: 'srt://주소:포트 또는 rist://…', whip: 'https://… (WHIP 주소)' };

// ------------------------------------------------------------------ 출력

function Output() {
  const s = useStore(studioStore, (x) => x.stream);
  const status = useStore(engineStore, (e) => e.status);
  const [lo, hi] = bitrateRange(s);
  const chosen = status.state === 'ready' ? ENCODER_LABEL[pickEncoder(s.encoder, status.encoders)] ?? pickEncoder(s.encoder, status.encoders) : null;
  return (
    <div>
      <EngineRow />
      <Row label="자동 최적화" desc="이 컴퓨터 성능을 재 보고 해상도·FPS·비트레이트·인코더를 추천해요.">
        <SBtn variant="secondary" onClick={() => studioStore.set({ settingsTab: null, optimizeOpen: true })}>
          자동으로 맞추기
        </SBtn>
      </Row>
      <Row label="인코더" desc={`자동: 이 PC에서 되는 하드웨어 인코더를 골라요 (인텔 QuickSync → NVIDIA → AMD → 소프트웨어).${chosen ? ` 이 PC에서 쓸 인코더: ${chosen}` : ''}`}>
        <select aria-label="인코더" value={s.encoder} onChange={(e) => setStream({ encoder: e.target.value as StreamSettings['encoder'] })} className={`${inputCls} w-56`}>
          <option value="auto">자동 (추천)</option>
          <option value="qsv">인텔 QuickSync</option>
          <option value="nvenc">NVIDIA NVENC</option>
          <option value="amf">AMD AMF</option>
          <option value="x264">소프트웨어 (x264)</option>
        </select>
      </Row>
      <Row label="비트레이트" desc={s.platform === 'chear' ? `권장: ${lo.toLocaleString()}~${hi.toLocaleString()} kbps` : `유튜브 권장: ${lo.toLocaleString()}~${hi.toLocaleString()} kbps`}>
        <span className="relative block w-56">
          <BitrateBox value={s.bitrate} onChange={(bitrate) => setStream({ bitrate })} />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-text-tertiary">kbps</span>
        </span>
      </Row>
      {(s.bitrate < lo || s.bitrate > hi) && <p className="pt-2 text-caption text-warning-text">권장 범위를 벗어났어요. 화질이 떨어지거나 끊길 수 있어요.</p>}
      <RecordRows />
    </div>
  );
}

/** 녹화 설정: 형식 · 화질 · 폴더 · 파일 나누기 · 리플레이 버퍼 길이 */
function RecordRows() {
  const r = useStore(studioStore, (x) => x.record);
  const busy = useStore(studioStore, (x) => !!x.recording || x.replay !== 'off');
  const pick = async () => {
    const dir = await desktop?.engine.pickFolder();
    if (dir) setRecord({ folder: dir });
  };
  return (
    <>
      <div className="pt-5 pb-1 text-caption font-bold text-text-secondary">녹화</div>
      {!hasEngine && <Note>웹 화면에서는 녹화 파일을 만들지 않아요. 설정만 저장돼요.</Note>}
      <Row label="녹화 형식" desc="MP4: 어디서나 열려요. MKV: 녹화 중 프로그램이 꺼져도 파일이 살아 있어요 (편집 프로그램에 따라 안 열릴 수 있어요).">
        <Seg label="녹화 형식" value={r.format} options={[['mp4', 'MP4'], ['mkv', 'MKV'], ['mov', 'MOV'], ['flv', 'FLV']]} onChange={(format) => setRecord({ format })} />
      </Row>
      <Row label="녹화 화질" desc="높음이 알맞아요. 무손실은 파일이 아주 커져요 (1시간에 수십 GB).">
        <Seg label="녹화 화질" value={r.quality} options={[['high', '높음'], ['higher', '아주 높음'], ['lossless', '무손실']]} onChange={(quality) => setRecord({ quality })} />
      </Row>
      <Row label="녹화 폴더" desc="녹화·리플레이 파일이 저장되는 곳이에요.">
        <span className="flex items-center gap-2">
          <span className="max-w-[260px] truncate text-caption text-text-secondary font-num" title={r.folder || '내 동영상\\투네이션 스튜디오'}>
            {r.folder || '내 동영상\\투네이션 스튜디오 (기본)'}
          </span>
          {hasEngine && (
            <SBtn size="sm" variant="secondary" onClick={() => void pick()}>
              폴더 고르기
            </SBtn>
          )}
          {r.folder && (
            <SBtn size="sm" variant="ghost" onClick={() => setRecord({ folder: '' })}>
              기본으로
            </SBtn>
          )}
        </span>
      </Row>
      <Row label="파일 나누기" desc="긴 방송을 정해진 시간마다 새 파일로 나눠 저장해요. 0이면 나누지 않아요. (이 엔진 버전은 녹화 일시정지를 지원하지 않아 대신 파일 나누기를 넣었어요)">
        <NumBox label="파일 나누기" value={r.splitMinutes} unit="분" onChange={(splitMinutes) => setRecord({ splitMinutes })} />
      </Row>
      <Row label="트랙 나누기" desc={r.format === 'flv' ? 'FLV 형식은 트랙을 하나만 담을 수 있어요. MP4·MKV·MOV를 골라 주세요.' : '1번 트랙(전체 소리)에 더해, 믹서 채널마다 ⚙ › 녹화 트랙에서 고른 2~6번 트랙을 따로 녹화해요. 편집할 때 마이크·게임 소리를 따로 다룰 수 있어요.'}>
        <Toggle on={r.trackSplit} onChange={(trackSplit) => setRecord({ trackSplit })} label="트랙 나누기" />
      </Row>
      <Row label="리플레이 버퍼 길이" desc="상태 줄의 리플레이 버튼을 켜 두면 방금 이만큼을 늘 기억했다가, [저장]하면 파일로 남겨요. (5~600초)">
        <NumBox label="리플레이 버퍼 길이" value={r.replaySeconds} unit="초" onChange={(replaySeconds) => setRecord({ replaySeconds })} />
      </Row>
      {busy && <Note>녹화나 리플레이 버퍼가 켜져 있는 동안 바꾼 설정은 다음에 켤 때 적용돼요.</Note>}
    </>
  );
}

/** 비트레이트 칸: 치는 동안은 글자만, 벗어나면 500~50000으로 맞춰 저장 (0으로 방송이 시작되지 않게) */
function BitrateBox({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const n = Number(text.replace(/[^\d]/g, ''));
    setText(null);
    if (n) onChange(Math.max(500, Math.min(50000, n)));
  };
  return (
    <input
      aria-label="비트레이트"
      inputMode="numeric"
      value={text ?? value.toLocaleString()}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      className={`${inputCls} pr-14 font-num`}
    />
  );
}

function NumBox({ label, value, unit, onChange }: { label: string; value: number; unit: string; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <span className="relative block w-32">
      <input
        aria-label={label}
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={() => {
          onChange(Number(text) || 0);
          setText(String(value));
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className={`${inputCls} pr-10 font-num`}
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-text-tertiary">{unit}</span>
    </span>
  );
}

// ------------------------------------------------------------------ 비디오

function Video() {
  const s = useStore(studioStore, (x) => x.stream);
  const dual = useStore(studioStore, (x) => x.dualOutput);
  return (
    <div>
      <Row label="가로 화면 해상도" desc="방송에 나가는 크기예요. 노트북은 720p를 추천해요.">
        <Seg label="가로 화면 해상도" value={s.resolution} options={[['1920x1080', '1080p'], ['1280x720', '720p']]} onChange={(resolution) => setStream({ resolution })} />
      </Row>
      <Row label="세로 화면 해상도" desc={dual ? '가로/세로 모드에서 세로 방송에 쓰여요.' : '위쪽 메뉴에서 [가로/세로 모드]를 켜면 쓰여요.'}>
        <Seg label="세로 화면 해상도" value={s.verticalResolution} options={[['1080x1920', '1080×1920'], ['720x1280', '720×1280']]} onChange={(verticalResolution) => setStream({ verticalResolution })} />
      </Row>
      <Row label="초당 프레임 (FPS)">
        <Seg label="초당 프레임" value={s.fps} options={[[30, '30'], [60, '60']]} onChange={(fps) => setStream({ fps })} />
      </Row>
      <PreviewRow />
      <Note>해상도·FPS는 방송·녹화 중이 아닐 때 바로 적용돼요. 방송 중에 바꾸면 방송을 끝낸 뒤 적용돼요.</Note>
    </div>
  );
}

/** 미리보기: 실제 화면(OBS) / 편집 화면 */
function PreviewRow() {
  const preview = useStore(engineStore, (e) => e.preview);
  if (!hasEngine) return null;
  return (
    <Row label="편집기 미리보기" desc="실제 화면: 방송 엔진이 그린 화면(캡처·카메라 포함)을 보여 줘요. 편집 화면: 가볍게 소스 자리만 보여 줘요 (컴퓨터가 느릴 때).">
      <Seg label="편집기 미리보기" value={preview} options={[['engine', '실제 화면'], ['editor', '편집 화면']]} onChange={setPreviewMode} />
    </Row>
  );
}

/** 방송 엔진 상태 한 줄 */
function EngineRow() {
  const status = useStore(engineStore, (e) => e.status);
  const text = status.state === 'ready' ? `준비됨${status.version ? ` · OBS ${status.version}` : ''}` : status.state === 'starting' ? '켜는 중…' : status.state === 'error' ? `오류: ${status.message}` : status.reason;
  return (
    <Row label="방송 엔진" desc="OBS 엔진으로 화면을 합치고 압축해 방송 서버로 보내요.">
      <span className={`text-caption font-semibold ${status.state === 'ready' ? 'text-success' : status.state === 'error' ? 'text-danger-text' : 'text-text-secondary'}`}>{text}</span>
    </Row>
  );
}

// ------------------------------------------------------------------ 오디오

function Audio() {
  const mixer = useStore(studioStore, (x) => x.mixer);
  const real = useDevices('audio_in') !== null;
  return (
    <div>
      {mixer.map((c) => (
        <Row key={c.id} label={c.name} desc={CHANNEL_META[c.kind].desc}>
          <ChannelDeviceSelect c={c} className="w-64" />
        </Row>
      ))}
      <Note>{real ? '이 PC의 실제 장치예요. 기본 장치는 윈도우 소리 설정을 따라가요. 오디오 소스는 믹서의 [+]로 더 넣을 수 있어요.' : '방송 엔진이 켜지면 이 PC의 실제 장치가 보여요. 지금 목록은 예시예요.'}</Note>
    </div>
  );
}

// ------------------------------------------------------------------ 단축키

function Hotkeys() {
  const overrides = useStore(studioStore, (x) => x.hotkeys);
  const global = useStore(studioStore, (x) => x.globalHotkeys);
  const scenes = useStore(studioStore, (x) => x.scenes);
  const mixer = useStore(studioStore, (x) => x.mixer);
  const actions = currentActions({ ...studioStore.get(), scenes, mixer });
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; text: string; tone: 'info' | 'error' } | null>(null);
  const groups: HotkeyGroup[] = ['방송', '장면', '소리', '프로그램'];
  const changed = Object.keys(overrides).length > 0;

  // 키 받기: 누른 키를 이 동작에 준다 (Esc 취소, Backspace 없음). 다른 동작이 쓰던 키면 옮겨 온다
  useEffect(() => {
    if (!editing) return;
    captureState.on = true;
    void desktop?.hotkeys?.setGlobal([]); // 전역 키가 키 받기를 가로채지 않게 잠깐 풀기
    const h = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') return setEditing(null);
      if (e.code === 'Backspace' || e.code === 'Delete') {
        setHotkey(editing, '');
        return setEditing(null);
      }
      const combo = comboFromEvent(e);
      if (!combo) return; // 보조 키만 누름 → 계속 기다림
      if (RESERVED.has(combo)) {
        setMsg({ id: editing, text: `${showKey(combo)}는 편집에 쓰는 키라 줄 수 없어요.`, tone: 'error' });
        return setEditing(null);
      }
      const other = conflictOf(actions, overrides, editing, combo);
      if (other) setHotkey(other.id, '');
      setHotkey(editing, combo);
      setMsg(other ? { id: editing, text: `「${other.label}」에서 이 키를 옮겨 왔어요.`, tone: 'info' } : null);
      setEditing(null);
    };
    window.addEventListener('keydown', h, true);
    return () => {
      window.removeEventListener('keydown', h, true);
      captureState.on = false;
      studioStore.set((x) => ({ hotkeys: { ...x.hotkeys } })); // 전역 키 다시 등록
    };
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <Row label="프로그램이 뒤에 있어도 단축키 쓰기" desc="게임 중에도 녹화·장면 바꾸기를 할 수 있어요. Ctrl·Alt가 들어간 키, F1~F24, 숫자패드 키만 돼요 (글자 키 하나는 다른 프로그램 타자를 막아서 안 돼요).">
        <Toggle on={global} onChange={(v) => studioStore.set({ globalHotkeys: v })} label="전역 단축키" />
      </Row>
      {groups.map((g) => (
        <div key={g}>
          <div className="pt-5 pb-1 text-caption font-bold text-text-secondary">{g}</div>
          {actions
            .filter((a) => a.group === g)
            .map((a) => (
              <HotkeyRow key={a.id} a={a} value={keyOf(a, overrides)} changed={a.id in overrides} editing={editing === a.id} global={global} msg={msg?.id === a.id ? msg : null} onEdit={() => { setMsg(null); setEditing(editing === a.id ? null : a.id); }} />
            ))}
        </div>
      ))}
      <div className="pt-5 pb-1 text-caption font-bold text-text-secondary">편집 (바꿀 수 없음)</div>
      {FIXED_KEYS.map((k) => (
        <Row key={k.keys} label={k.label}>
          <kbd className="inline-flex h-7 px-2 items-center rounded-tag border border-line bg-surface-raised font-num text-caption font-semibold text-text-secondary">{k.keys}</kbd>
        </Row>
      ))}
      <div className="pt-4 flex items-center gap-2">
        <SBtn size="sm" variant="secondary" disabled={!changed} onClick={() => studioStore.set({ hotkeys: {} })}>
          모두 기본으로
        </SBtn>
        <span className="text-micro text-text-tertiary">키 칸을 누르고 원하는 키를 누르세요. Esc 취소, Backspace 지우기.</span>
      </div>
      <Note>글자를 입력하는 칸에 있을 때와 설정 같은 창이 열려 있을 때는 단축키가 동작하지 않아요 (AI 에이전트 키는 언제나 동작).</Note>
    </div>
  );
}

// ------------------------------------------------------------------ 후원 장면 전환

function DonationScenes() {
  const cfg = useStore(studioStore, (x) => x.sceneRules);
  const scenes = useStore(studioStore, (x) => x.scenes);
  return (
    <div>
      <Row label="후원이 오면 장면 바꾸기" desc="아래 규칙에 맞는 후원이 들어오면 방송 장면을 잠깐 바꿨다가 원래 장면으로 돌아와요. 그사이 장면을 직접 바꾸면 돌아가지 않아요.">
        <Toggle on={cfg.enabled} onChange={(v) => setSceneRules({ enabled: v })} label="후원 장면 전환" />
      </Row>
      <Row label="방송 중일 때만" desc="끄면 방송 전에도 후원이 오면 장면을 바꿔요.">
        <Toggle on={cfg.liveOnly} onChange={(v) => setSceneRules({ liveOnly: v })} label="방송 중일 때만" />
      </Row>
      <div className="pt-5 pb-2 flex items-center gap-2">
        <span className="flex-1 text-caption font-bold text-text-secondary">
          규칙 {cfg.rules.length}/{MAX_RULES}
        </span>
        <SBtn size="sm" variant="secondary" disabled={cfg.rules.length >= MAX_RULES || scenes.length < 2} onClick={() => addRule()}>
          <Plus size={14} /> 규칙 추가
        </SBtn>
      </div>
      {scenes.length < 2 && <Note>장면이 2개 이상 있어야 바꿀 수 있어요.</Note>}
      {cfg.rules.length === 0 ? (
        <div className="rounded-control border border-dashed border-line px-4 py-6 text-center text-caption text-text-tertiary">
          예: 「텍스트 후원 10,000캐시 이상이면 『축하』 장면 10초」
          <br />
          [규칙 추가]를 누르거나 AI 에이전트에게 「만 원 넘는 후원 오면 축하 장면으로 10초 바꿔 줘」라고 말해 보세요.
        </div>
      ) : (
        <div className="space-y-2">
          {cfg.rules.map((r) => (
            <RuleCard key={r.id} r={r} scenes={scenes} dim={!cfg.enabled} />
          ))}
        </div>
      )}
      <Note>여러 규칙이 맞으면 금액 기준이 큰 규칙을 따라요. 후원이 이어서 오면 시간이 늘어나요. 스튜디오 모드에서는 방송 화면만 바뀌고 편집 화면은 그대로예요.</Note>
    </div>
  );
}

function RuleCard({ r, scenes, dim }: { r: SceneRule; scenes: Scene[]; dim: boolean }) {
  const missing = !scenes.some((s) => s.id === r.sceneId);
  return (
    <div data-testid="scene-rule" className={`rounded-control border border-line bg-surface-raised p-3 space-y-2 ${dim || !r.enabled ? 'opacity-70' : ''}`}>
      <div className="flex items-center gap-2">
        <Toggle on={r.enabled} onChange={(v) => updateRule(r.id, { enabled: v })} label="규칙 켜기" />
        <div className="flex-1 min-w-0">
          <select aria-label="후원 종류" value={r.kind} onChange={(e) => updateRule(r.id, { kind: e.target.value as RuleKind })} className={inputCls}>
            {RULE_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div className="relative w-40 shrink-0">
          <input
            aria-label="최소 금액"
            inputMode="numeric"
            value={r.minCash ? r.minCash.toLocaleString() : ''}
            placeholder="금액 무관"
            onChange={(e) => updateRule(r.id, { minCash: Math.min(10_000_000, Number(e.target.value.replace(/[^\d]/g, '')) || 0) })}
            className={`${inputCls} pr-14 font-num`}
          />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-micro text-text-tertiary pointer-events-none">캐시 이상</span>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="pl-1 text-caption text-text-tertiary">→</span>
        <div className="flex-1 min-w-0">
          <select aria-label="바꿀 장면" value={missing ? '' : r.sceneId} onChange={(e) => updateRule(r.id, { sceneId: e.target.value })} className={`${inputCls} ${missing ? 'border-warning-line' : ''}`}>
            {missing && <option value="">장면을 골라 주세요</option>}
            {scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="w-32 shrink-0">
          <select aria-label="띄울 시간" value={r.seconds} onChange={(e) => updateRule(r.id, { seconds: Number(e.target.value) })} className={inputCls}>
            {RULE_SECONDS.map((s) => (
              <option key={s} value={s}>
                {secondsLabel(s)}
              </option>
            ))}
          </select>
        </div>
        <SBtn size="sm" variant="ghost" disabled={missing} onClick={() => testRule(r)}>
          시험
        </SBtn>
        <button aria-label="규칙 지우기" title="규칙 지우기" onClick={() => removeRule(r.id)} className="w-8 h-8 rounded-control flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-surface">
          <Trash2 size={15} />
        </button>
      </div>
      {missing && <div className="text-micro text-warning-text">가리키던 장면이 없어요 (지웠거나 다른 장면 컬렉션). 장면을 다시 골라 주세요.</div>}
    </div>
  );
}

function HotkeyRow({ a, value, changed, editing, global, msg, onEdit }: { a: HotkeyAction; value: string; changed: boolean; editing: boolean; global: boolean; msg: { text: string; tone: 'info' | 'error' } | null; onEdit: () => void }) {
  return (
    <Row
      label={a.label}
      desc={
        msg ? (
          <span className={msg.tone === 'error' ? 'text-danger-text' : 'text-link'}>{msg.text}</span>
        ) : global && value && !canBeGlobal(value) ? (
          '이 키는 프로그램이 앞에 있을 때만 동작해요'
        ) : undefined
      }
    >
      <span className="flex items-center gap-1.5">
        <button
          aria-label={`${a.label} 단축키`}
          onClick={onEdit}
          className={`min-w-[120px] h-8 px-3 rounded-control border font-num text-caption font-semibold ${editing ? 'border-brand bg-brand-tint text-link animate-pulse' : value ? 'border-line-strong bg-surface-raised text-text hover:border-brand' : 'border-dashed border-line-control text-text-tertiary hover:border-brand'}`}
        >
          {editing ? '키를 누르세요…' : showKey(value)}
        </button>
        <button aria-label={`${a.label} 기본으로`} title={`기본으로 (${showKey(a.def)})`} disabled={!changed} onClick={() => setHotkey(a.id, null)} className="w-7 h-7 rounded-control flex items-center justify-center text-text-tertiary hover:text-text hover:bg-surface-raised disabled:opacity-0">
          <RefreshCw size={13} />
        </button>
      </span>
    </Row>
  );
}

// ------------------------------------------------------------------ 모양

function Appearance() {
  const theme = useStore(settingsStore, (s) => s.theme);
  return (
    <div>
      <Row label="테마">
        <Seg label="테마" value={theme} options={[['dark', '다크'], ['light', '라이트']]} onChange={(t) => api.updateSettings({ theme: t })} />
      </Row>
    </div>
  );
}

// ------------------------------------------------------------------ 업데이트

function Update() {
  const [st, setSt] = useState<UpdateStatus>({ state: desktop ? 'idle' : 'unsupported' });
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!desktop) return;
    void desktop.updates.status().then(setSt);
    void desktop.updates.getAuto().then(setAuto);
    return desktop.updates.onStatus(setSt);
  }, []);
  const text =
    st.state === 'checking' ? '새 버전을 확인하는 중…'
    : st.state === 'latest' ? '최신 버전이에요.'
    : st.state === 'available' ? `새 버전 ${st.version}이 있어요.`
    : st.state === 'downloading' ? `${st.version} 받는 중… ${Math.round(st.percent)}%`
    : st.state === 'downloaded' ? `${st.version}을 받았어요. 곧 다시 시작해서 설치해요.`
    : st.state === 'error' ? `확인하지 못했어요: ${st.message}`
    : st.state === 'unsupported' ? '설치한 프로그램에서만 업데이트를 확인해요.'
    : '아직 확인하지 않았어요.';
  return (
    <div>
      <Row label={`지금 버전 ${APP_VERSION}`} desc={text}>
        {st.state === 'available' ? (
          <SBtn variant="primary" onClick={() => void desktop?.updates.download()}>
            <Download size={14} /> 받고 다시 시작
          </SBtn>
        ) : (
          <SBtn disabled={!desktop || st.state === 'checking' || st.state === 'downloading' || st.state === 'unsupported'} onClick={() => void desktop?.updates.check()}>
            <RefreshCw size={14} /> 지금 확인
          </SBtn>
        )}
      </Row>
      <Row label="자동으로 확인" desc="프로그램을 켤 때 새 버전이 있는지 확인하고 알려 줘요.">
        <Toggle
          on={auto}
          disabled={!desktop}
          label="자동으로 확인"
          onChange={(v) => {
            setAuto(v);
            void desktop?.updates.setAuto(v);
          }}
        />
      </Row>
      <Note>방송 중에는 업데이트를 설치하지 않아요. 새 버전은 GitHub 릴리스에서 받아요.</Note>
    </div>
  );
}

// ------------------------------------------------------------------ 프로그램 정보

const SOURCE_URL = 'https://github.com/caprisontoon/toona-studio';

function About() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => void desktop?.app.info().then(setInfo), []);
  return (
    <div className="space-y-4 text-body text-text">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-text-secondary">프로그램</dt>
        <dd className="font-semibold">투네이션 스튜디오 {APP_VERSION}</dd>
        {info && (
          <>
            <dt className="text-text-secondary">Electron</dt>
            <dd className="font-num">{info.electron} (Chromium {info.chrome})</dd>
          </>
        )}
        <dt className="text-text-secondary">방송 엔진</dt>
        <dd>
          <EngineText />
        </dd>
        {desktop?.app.openLogs && (
          <>
            <dt className="text-text-secondary">오류 기록</dt>
            <dd className="flex items-center gap-3">
              <button className="inline-flex items-center gap-1 font-semibold text-link" onClick={() => desktop?.app.openLogs()}>
                오류 기록 폴더 열기 <ExternalLink size={12} />
              </button>
              <span className="text-caption text-text-tertiary">프로그램이 꺼지거나 멈췄을 때 이 폴더의 파일을 보내 주세요</span>
            </dd>
          </>
        )}
        <dt className="text-text-secondary">라이선스</dt>
        <dd>GPL-2.0 이상 (OBS 엔진 라이선스를 따라요)</dd>
        <dt className="text-text-secondary">소스 코드</dt>
        <dd>
          <button className="inline-flex items-center gap-1 font-semibold text-link" onClick={() => openUrl(SOURCE_URL)}>
            {SOURCE_URL.replace('https://', '')} <ExternalLink size={12} />
          </button>
        </dd>
        <dt className="text-text-secondary">공식 홈페이지</dt>
        <dd>
          <button className="inline-flex items-center gap-1 font-semibold text-link" onClick={() => openUrl('https://toon.at')}>
            toon.at <ExternalLink size={12} />
          </button>
        </dd>
      </dl>
      <div>
        <h3 className="mb-1.5 text-caption font-bold text-text-secondary">오픈소스 고지</h3>
        <ul className="text-caption text-text-tertiary space-y-1 list-disc pl-4">
          <li>Electron · Chromium (MIT, BSD) · React (MIT) · Tailwind CSS (MIT) · lucide 아이콘 (ISC)</li>
          <li>제주고딕 글꼴 (SIL Open Font License 1.1)</li>
          <li>OBS Studio (libobs) · obs-studio-node 0.27.41 (GPL-2.0) — 방송 엔진. 소스: github.com/obsproject/obs-studio, github.com/stream-labs/obs-studio-node</li>
          <li>화면 배치는 OBS 기반 방송 프로그램들의 일반적인 구성을 참고했고, 다른 회사의 로고·이름·아이콘은 쓰지 않았어요.</li>
        </ul>
      </div>
    </div>
  );
}

function EngineText() {
  const status = useStore(engineStore, (e) => e.status);
  if (status.state === 'ready') return <span className="font-num">OBS {status.version || ''} · 준비됨</span>;
  if (status.state === 'starting') return <span>켜는 중…</span>;
  return <span className="text-text-secondary">{status.state === 'error' ? `오류: ${status.message}` : status.reason}</span>;
}
