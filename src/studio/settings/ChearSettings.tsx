// 치어 계정 연결 화면: 설정 › 치어 연동 탭과, 설정 › 송출에서 치어를 골랐을 때 보이는 카드.
import { ExternalLink, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { CHEAR_HOST } from '../../api/chear';
import { Confirm } from '../../components/ui';
import { desktop, openUrl } from '../../platform';
import { api } from '../../state/app';
import { useStore } from '../../state/store';
import { SBtn } from '../parts';
import { canLinkChear, loginChear, logoutChear, matchChearQuality } from '../chearLink';
import { openSettings, studioStore } from '../store';

/** 계정·연결 상태와 [치어 로그인] / [다시 확인] / [연결 끊기] */
export function ChearCard() {
  const c = useStore(studioStore, (s) => s.chear);
  const live = useStore(studioStore, (s) => s.live.state !== 'off');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const linked = c.state === 'ready' || c.state === 'error';
  const run = async (job: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    setError(await job());
    setBusy(false);
  };
  const reload = async () => {
    const r = await desktop!.chear.reload();
    if (r.ok) api.toast('치어 정보를 다시 받았어요');
    return r.ok ? null : r.error;
  };
  const status = { off: ['bg-text-tertiary', '연결 전'], checking: ['bg-warning', '확인하는 중…'], ready: ['bg-live', '연결됨'], error: ['bg-danger', '서버에 연결하지 못함'] }[c.state];
  const message = error ?? c.error;
  return (
    <div className="space-y-2">
      <div data-testid="chear-card" data-state={c.state} className="rounded-card border border-line bg-surface px-4 py-4 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 shrink-0 rounded-pill ${status[0]}`} />
            {c.nickname ? (
              <span translate="no" className="text-body font-bold text-text break-all">
                {c.nickname}
              </span>
            ) : (
              <span className="text-body font-bold text-text">치어 계정을 연결하세요</span>
            )}
          </div>
          <p className="mt-1 text-caption text-text-secondary">{canLinkChear ? (c.state === 'off' ? '로그인하면 송출 설정과 치어 위젯이 자동으로 연결돼요.' : status[1]) : '치어 연결은 설치형 프로그램에서 할 수 있어요.'}</p>
        </div>
        {linked ? (
          <>
            <SBtn size="sm" disabled={busy} onClick={() => void run(reload)}>
              <RefreshCw size={13} /> 다시 확인
            </SBtn>
            <SBtn size="sm" disabled={busy || live} title={live ? '방송 중에는 연결을 끊을 수 없어요' : undefined} onClick={() => setLeaving(true)}>
              <LogOut size={13} /> 연결 끊기
            </SBtn>
          </>
        ) : (
          <SBtn variant="primary" disabled={!canLinkChear || busy || c.state === 'checking'} onClick={() => void run(loginChear)} data-testid="chear-login">
            <LogIn size={14} /> {busy ? '로그인 창에서 진행해 주세요' : '치어 로그인'}
          </SBtn>
        )}
      </div>
      {message && <p className="text-caption text-danger-text">{message}</p>}
      {c.state === 'ready' && c.streamProblem && <p className="text-caption text-danger-text">{c.streamProblem}</p>}
      {leaving && (
        <Confirm
          confirmLabel="연결 끊기"
          message="치어 계정 연결을 끊을까요?"
          note="장면에 넣은 치어 위젯은 남아 있고, 다시 연결하면 나와요. 로그인 창의 구글 계정은 기억해 둬요."
          onCancel={() => setLeaving(false)}
          onConfirm={() => {
            setLeaving(false);
            void logoutChear(false);
          }}
        />
      )}
    </div>
  );
}

/** 송출 설정에서 치어를 골랐을 때: 서버 주소·스트림 키 칸 대신 보인다 */
export function ChearStream() {
  const c = useStore(studioStore, (s) => s.chear);
  const q = c.quality;
  return (
    <div className="space-y-3">
      <ChearCard />
      {c.state === 'ready' && !c.streamProblem && (
        <div className="rounded-control bg-surface-raised border border-line px-3 py-2.5 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-caption font-semibold text-text">서버 주소와 스트림 키는 자동으로 들어가요</p>
            <p className="text-micro text-text-tertiary">방송을 시작할 때마다 치어에서 새로 받아요. 스트림 키는 화면에 보이지 않고 저장하지도 않아요.</p>
            {q && <p className="mt-1 text-micro text-text-secondary">{`치어 권장 화질: ${q.height}p · ${q.fps}fps · ${q.kbps.toLocaleString()}kbps`}</p>}
          </div>
          {q && (
            <SBtn size="sm" onClick={matchChearQuality}>
              권장 화질로 맞추기
            </SBtn>
          )}
        </div>
      )}
    </div>
  );
}

/** 설정 › 치어 연동 */
export function ChearTab() {
  const c = useStore(studioStore, (s) => s.chear);
  const [clearing, setClearing] = useState(false);
  return (
    <div className="space-y-5">
      <ChearCard />
      {c.state === 'ready' && c.chatOff && <p className="text-caption text-warning-text">치어 스튜디오의 위젯 설정에서 외부 위젯이 꺼져 있어 채팅창이 비어 보여요. 치어 스튜디오에서 켜 주세요.</p>}
      <div className="flex flex-wrap gap-2">
        <SBtn size="sm" onClick={() => openSettings('stream')}>
          송출 설정 열기
        </SBtn>
        <SBtn size="sm" onClick={() => studioStore.set({ settingsTab: null, page: 'widgets', widgetTab: 'chear' })}>
          치어 위젯 추가하기
        </SBtn>
        <SBtn size="sm" variant="ghost" onClick={() => openUrl(`${CHEAR_HOST}/studio`)}>
          치어 스튜디오 열기 <ExternalLink size={12} />
        </SBtn>
      </div>
      <ul className="text-caption text-text-tertiary space-y-1 list-disc pl-4">
        <li>지금은 치어 개발 서버(dev.chear.live) 계정만 연결할 수 있어요.</li>
        <li>방송 플랫폼을 치어로 고르거나, 함께 송출에 치어를 더해 다른 플랫폼과 같이 보낼 수 있어요.</li>
        <li>치어 채팅창은 치어에서 방송 중일 때 채팅이 보여요.</li>
      </ul>
      {canLinkChear && (
        <div className="pt-4 border-t border-line-subtle flex items-center gap-4">
          <div className="flex-1 min-w-0">
            <div className="text-body font-semibold text-text">로그인 창에 저장된 계정 지우기</div>
            <div className="mt-0.5 text-caption text-text-tertiary">구글 계정 기록까지 모두 지우고 치어 연결도 끊어요. 여럿이 쓰는 PC에서 쓰세요.</div>
          </div>
          <SBtn size="sm" onClick={() => setClearing(true)}>
            지우기
          </SBtn>
        </div>
      )}
      {clearing && (
        <Confirm
          danger
          confirmLabel="지우기"
          message="로그인 창에 저장된 계정을 모두 지울까요?"
          note="다음에 연결할 때 구글 계정을 처음부터 입력해야 해요."
          onCancel={() => setClearing(false)}
          onConfirm={() => {
            setClearing(false);
            void logoutChear(true).then(() => api.toast('저장된 계정을 지웠어요'));
          }}
        />
      )}
    </div>
  );
}
