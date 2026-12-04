import { ArrowLeft, ExternalLink, Play as PlayIcon, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../state/app';
import { mmss, useData, useNow } from '../lib/hooks';
import { embedUrl } from '../lib/video';
import { useT } from '../lib/i18n';
import { openUrl } from '../platform';
import type { DrawingPoint, PendingItem } from '../types';
import { DrawingCanvas } from './DrawingCanvas';
import { Button, Cash, Empty, fieldClass } from '../components/ui';
import { KindTag } from './donations/parts';


/**
 * 대기 중인 후원 목록 + 미리보기·정답 입력 화면 (리모컨의 같은 화면에서 가져옴). 스튜디오 오른쪽 도크에서 쓴다.
 * studio: 스튜디오 팝오버 (제목줄 없음, 영상 수락 버튼은 [재생 허용])
 */
export function PendingView({ studio = false, emptyText = '대기 중인 후원이 없습니다.' }: { studio?: boolean; emptyText?: string }) {
  const pending = useData((d) => d.pending);
  const now = useNow();
  const [detail, setDetail] = useState<string | null>(null);
  const current = pending.find((p) => p.id === detail);

  if (current?.kind === 'play' && current.challenging) return <PlayQuestion p={current} now={now} onBack={() => setDetail(null)} />;
  if (current?.kind === 'video') return <VideoPreview p={current} onBack={() => setDetail(null)} />;
  if (current?.kind === 'drawing') return <DrawingPreview p={current} onBack={() => setDetail(null)} />;

  return (
    <div className="h-full flex flex-col">
      {pending.length === 0 ? (
        <Empty>{emptyText}</Empty>
      ) : (
        <ul className="flex-1 overflow-auto p-2.5 space-y-2">
          {pending.map((p) => (
            <Card key={p.id} p={p} now={now} studio={studio} onOpen={() => setDetail(p.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** 카드 = surface-raised + 1px line + radius-card. 종류 태그는 외곽선형, 버튼은 주 버튼 / 외곽선 버튼 한 쌍. */
function Card({ p, now, onOpen, studio }: { p: PendingItem; now: number; onOpen: () => void; studio?: boolean }) {
  const t = useT();
  const remain = p.deadline - now;
  const urgent = remain < 15_000;
  const cashLabel = p.kind === 'video' || p.kind === 'drawing' ? '후원캐시' : '성공캐시';
  const desc =
    p.kind === 'quest' ? p.title
    : p.kind === 'video' ? `[${p.platform}] ${p.title}`
    : p.kind === 'drawing' ? `[그림] ${p.title}`
    : p.kind === 'luckybox' ? '럭키박스 결과 확인 대기'
    : '플레이 후원 도전 대기';
  return (
    <li className="rounded-card bg-surface-raised border border-line p-3">
      <div className="flex items-center gap-2 min-w-0">
        <KindTag kind={p.kind} />
        <span className="flex-1 min-w-0 truncate font-semibold text-text">{p.nickname}</span>
        <span className="shrink-0 text-text" title={cashLabel}><Cash value={p.cash} /></span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-caption">
        <span className={`flex-1 min-w-0 truncate ${p.kind === 'quest' ? 'text-text font-semibold' : 'text-text-secondary'}`}>{desc}</span>
        <span className={`shrink-0 flex items-center gap-1 tabular-nums ${urgent ? 'text-danger font-semibold' : 'text-text-tertiary'}`}>
          <Timer size={12} /> {p.kind === 'play' && p.challenging ? '남은 시간' : '[남은 시간]'} {mmss(remain)}
        </span>
      </div>
      {p.kind === 'video' && (
        <button onClick={onOpen} className="mt-2 w-full flex items-center gap-2 rounded-control border border-line p-1.5 text-left hover:bg-surface-sunken">
          <img src={p.thumbnail} alt="" className="w-16 aspect-video rounded-tag object-cover" />
          <span className="flex-1 min-w-0 text-caption text-text-body truncate">{p.title}</span>
          <span className="text-caption font-semibold text-link shrink-0">{t('미리보기')} ▶</span>
        </button>
      )}
      {p.kind === 'drawing' && (
        <button onClick={onOpen} className="mt-2 w-full flex items-center justify-between gap-2 rounded-control border border-line px-2.5 py-1.5 text-left hover:bg-surface-sunken">
          <span className="text-caption text-text-body truncate">그림 보기</span>
          <span className="text-caption font-semibold text-link shrink-0">{t('미리보기')} ▶</span>
        </button>
      )}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {p.kind === 'quest' && !p.accepted && (
          <>
            <Button onClick={() => api.acceptPending(p.id)}>{t('수락')}</Button>
            <Button variant="outline" onClick={() => api.rejectPending(p.id)}>{t('거절')}</Button>
          </>
        )}
        {p.kind === 'quest' && p.accepted && (
          <>
            <Button onClick={() => api.resolveQuest(p.id, true)}>{t('성공')}</Button>
            <Button variant="outline" onClick={() => api.resolveQuest(p.id, false)}>{t('실패')}</Button>
          </>
        )}
        {p.kind === 'luckybox' && <LuckyBoxPicker p={p} />}
        {p.kind === 'play' && (
          <Button className="col-span-2" variant={p.challenging ? 'secondary' : 'primary'} onClick={() => { if (!p.challenging) api.startPlay(p.id); onOpen(); }}>
            {p.challenging ? t('도전 중') : t('도전')}
          </Button>
        )}
        {(p.kind === 'video' || p.kind === 'drawing') && (
          <>
            <Button onClick={() => api.acceptPending(p.id)}>{studio && p.kind === 'video' ? '재생 허용' : t('수락')}</Button>
            <Button variant="outline" onClick={() => api.rejectPending(p.id)}>{t('거절')}</Button>
          </>
        )}
      </div>
    </li>
  );
}

/** 럭키박스: 번호를 고르면 [선택] 활성화 (p66 ②) */
function LuckyBoxPicker({ p }: { p: Extract<PendingItem, { kind: 'luckybox' }> }) {
  const [box, setBox] = useState<number | null>(null);
  return (
    <div className="col-span-2 space-y-1.5">
      <div className="grid grid-cols-6 gap-1">
        {Array.from({ length: p.boxes }, (_, i) => i + 1).map((n) => (
          <button key={n} aria-pressed={box === n} onClick={() => setBox(n)} className={`h-[30px] rounded-control border text-caption font-semibold font-num ${box === n ? 'bg-brand border-brand text-text-on-brand' : 'bg-surface border-line-strong text-text hover:bg-surface-sunken'}`}>
            {n}
          </button>
        ))}
      </div>
      <Button className="w-full" disabled={box === null} onClick={() => box !== null && api.pickLuckyBox(p.id, box)}>선택</Button>
    </div>
  );
}

/** 플레이 후원 정답 입력 (p67). 도전 후 남은 시간은 도네이터가 정한 제한 시간이며, 초과 시 오답 처리된다. */
function PlayQuestion({ p, now, onBack }: { p: Extract<PendingItem, { kind: 'play' }>; now: number; onBack: () => void }) {
  const [answer, setAnswer] = useState('');
  const modeLabel = { choice: '[객관식]', initial: '[주관식]', drawing: '[그림]' }[p.mode];
  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center gap-2 px-2 h-10 border-b border-line shrink-0">
        <button aria-label="뒤로 가기" onClick={onBack} className="p-1 rounded-control text-text-secondary hover:text-text hover:bg-surface-raised"><ArrowLeft size={15} /></button>
        <span className="text-body font-semibold text-text">플레이 후원 정답 입력</span>
        <span className="ml-auto text-caption tabular-nums text-danger font-semibold">남은 시간 {mmss(p.deadline - now)}</span>
      </div>
      <div className="flex-1 overflow-auto p-3 space-y-3 text-body">
        <div className="text-caption text-text-secondary">{p.nickname} · {modeLabel}</div>
        {p.mode === 'drawing' && <div className="aspect-video rounded-card bg-surface-raised border border-line flex items-center justify-center text-text-tertiary">그림 문제</div>}
        <p className="text-[0.875rem] font-semibold text-text leading-relaxed">{p.question}</p>
        {p.choices ? (
          <div className="grid grid-cols-2 gap-1.5">
            {p.choices.map((c, i) => (
              <button key={c} aria-pressed={answer === c} onClick={() => setAnswer(c)} className={`h-[34px] rounded-control border font-semibold ${answer === c ? 'bg-brand border-brand text-text-on-brand' : 'bg-surface-raised border-line-strong text-text hover:bg-surface-sunken'}`}>
                {i + 1}. {c}
              </button>
            ))}
          </div>
        ) : (
          <>
            {p.hint && <p className="text-text-secondary">[힌트] {p.hint}</p>}
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value.replace(/[^ㄱ-ㅎㅏ-ㅣ가-힣\s]/g, ''))}
              placeholder="정답 입력 (한글만 가능)"
              maxLength={p.answerLength ?? 20}
              className={`${fieldClass} w-full h-[34px]`}
            />
            {p.answerLength && <p className="text-caption text-text-tertiary">[글자 수 : {p.answerLength}]</p>}
          </>
        )}
      </div>
      <div className="p-2.5 grid grid-cols-2 gap-1.5 border-t border-line">
        <Button variant="outline" onClick={() => { api.giveUpPlay(p.id); onBack(); }}>포기</Button>
        <Button disabled={!answer.trim()} onClick={() => { api.submitPlay(p.id, answer); onBack(); }}>정답 제출</Button>
      </div>
    </div>
  );
}

/** 그림 후원 미리보기: 서버에서 획을 받아 캔버스에 그린 뒤 수락·거절 */
function DrawingPreview({ p, onBack }: { p: Extract<PendingItem, { kind: 'drawing' }>; onBack: () => void }) {
  const t = useT();
  const [points, setPoints] = useState<DrawingPoint[] | null | undefined>(p.strokes);
  useEffect(() => {
    if (p.strokes) return;
    let alive = true;
    void Promise.resolve(api.drawingStrokes(p.id)).then((r) => alive && setPoints(r ?? null));
    return () => {
      alive = false;
    };
  }, [p.id, p.strokes]);
  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center gap-2 px-2 h-10 border-b border-line shrink-0">
        <button aria-label="뒤로 가기" onClick={onBack} className="p-1 rounded-control text-text-secondary hover:text-text hover:bg-surface-raised"><ArrowLeft size={15} /></button>
        <span className="text-body font-semibold text-text">그림 후원 미리보기</span>
      </div>
      <div className="flex-1 overflow-auto p-3 space-y-2">
        {points ? (
          <DrawingCanvas points={points} />
        ) : (
          <div className="w-full aspect-video rounded-card bg-surface-raised border border-line flex items-center justify-center text-caption text-text-tertiary">
            {points === null ? '그림을 불러오지 못했습니다.' : '그림을 불러오는 중…'}
          </div>
        )}
        <div className="text-body font-semibold text-text">[그림] {p.title}</div>
        <div className="text-caption text-text-secondary">{p.nickname} · <Cash value={p.cash} /> 캐시</div>
      </div>
      <div className="p-2.5 grid grid-cols-2 gap-1.5 border-t border-line">
        <Button onClick={() => { api.acceptPending(p.id); onBack(); }}>{t('수락')}</Button>
        <Button variant="outline" onClick={() => { api.rejectPending(p.id); onBack(); }}>{t('거절')}</Button>
      </div>
    </div>
  );
}

/** 영상 후원 미리보기 (p64 ①) */
function VideoPreview({ p, onBack }: { p: Extract<PendingItem, { kind: 'video' }>; onBack: () => void }) {
  const t = useT();
  const [playing, setPlaying] = useState(false);
  const embed = embedUrl(p);
  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center gap-2 px-2 h-10 border-b border-line shrink-0">
        <button aria-label="뒤로 가기" onClick={onBack} className="p-1 rounded-control text-text-secondary hover:text-text hover:bg-surface-raised"><ArrowLeft size={15} /></button>
        <span className="text-body font-semibold text-text">영상 후원 미리보기</span>
      </div>
      <div className="flex-1 overflow-auto p-3 space-y-2">
        {/* 썸네일을 누르면 이 자리에서 재생한다 (유튜브). 그 밖의 플랫폼은 브라우저로 연다 */}
        {playing && embed ? (
          <iframe
            src={embed}
            title={`${p.title} 미리보기`}
            className="block w-full aspect-video rounded-card bg-black"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : (
          <button onClick={() => (embed ? setPlaying(true) : openUrl(p.url))} aria-label="영상 재생" className="relative block w-full rounded-card overflow-hidden">
            <img src={p.thumbnail} alt="영상 썸네일" className="w-full aspect-video object-cover" />
            <span className="absolute inset-0 flex items-center justify-center"><PlayIcon size={36} className="text-white drop-shadow" /></span>
          </button>
        )}
        <div className="text-body font-semibold text-text">[{p.platform}] {p.title}</div>
        <div className="text-caption text-text-secondary">{p.nickname} · <Cash value={p.cash} /> 캐시</div>
        <button onClick={() => openUrl(p.url)} className="text-caption font-semibold text-link flex items-center gap-1"><ExternalLink size={12} /> 영상 보러 가기</button>
      </div>
      <div className="p-2.5 grid grid-cols-2 gap-1.5 border-t border-line">
        <Button onClick={() => { api.acceptPending(p.id); onBack(); }}>{t('수락')}</Button>
        <Button variant="outline" onClick={() => { api.rejectPending(p.id); onBack(); }}>{t('거절')}</Button>
      </div>
    </div>
  );
}
