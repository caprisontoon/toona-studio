// 첫 실행 안내: ① 투네이션 로그인 → ② 시작할 장면 고르기 → ③ 스트림 키 넣기.
// 처음 켰을 때 한 번 뜨고, 설정 > 일반 [시작 안내 다시 보기]로 다시 열 수 있다.
import { Check, KeyRound, LayoutTemplate, LogIn, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { useData } from '../lib/hooks';
import { dataSource } from '../lib/dataSource';
import { SBtn } from './parts';
import { ChildWindow } from './Window';
import { hasEngine } from './engine';
import { SceneThumb } from './editor/SceneThumb';
import { addScene, finishOnboarding, openSettings, selectScene, streamReady, studioStore } from './store';

export function Onboarding() {
  const ready = useData((d) => d.session.phase === 'ready');
  const user = useData((d) => d.session.user);
  const scenes = useStore(studioStore, (s) => s.scenes);
  const active = useStore(studioStore, (s) => s.activeSceneId);
  const keyReady = useStore(studioStore, (s) => streamReady(s.stream));
  const [picked, setPicked] = useState(false);
  const loginDone = ready && dataSource === 'server';
  const doneCount = [loginDone, picked, keyReady].filter(Boolean).length;
  return (
    <ChildWindow
      testId="onboarding"
      title="투네이션 스튜디오 시작하기"
      onClose={finishOnboarding}
      width={760}
      height={640}
      footer={
        <>
          <span className="flex-1 text-caption text-text-tertiary">{doneCount}/3 완료 · 설정 &gt; 일반에서 이 안내를 다시 볼 수 있어요</span>
          <SBtn variant="ghost" onClick={finishOnboarding}>
            나중에 하기
          </SBtn>
          <SBtn variant="primary" onClick={finishOnboarding} data-testid="onboarding-done">
            시작하기
          </SBtn>
        </>
      }
    >
      <div className="h-full overflow-y-auto p-5 space-y-3">
        <Step n={1} done={loginDone} icon={<LogIn size={16} />} title="투네이션 로그인" desc={loginDone ? `${user?.nickname ?? ''} 계정으로 로그인했어요. 위젯이 자동으로 연결돼요.` : ready ? '지금은 예시 데이터로 보고 있어요. 로그인하면 내 위젯과 후원이 연결돼요.' : '로그인하면 내 위젯이 자동으로 연결되고 후원 알림이 보여요.'}>
          {!loginDone && (
            <SBtn variant="primary" onClick={() => openSettings('toonation')}>
              로그인
            </SBtn>
          )}
        </Step>
        <Step n={2} done={picked} icon={<LayoutTemplate size={16} />} title="시작할 장면 고르기" desc="장면은 방송 화면 하나예요. 고른 장면을 편집기에서 바로 고칠 수 있어요.">
          {null}
        </Step>
        <div className="pl-12 grid grid-cols-3 gap-2.5">
          {scenes.slice(0, 5).map((sc) => (
            <button
              key={sc.id}
              aria-pressed={picked && sc.id === active}
              onClick={() => {
                selectScene(sc.id);
                setPicked(true);
              }}
              className={`text-left rounded-control border p-1.5 transition-colors ${picked && sc.id === active ? 'border-brand ring-1 ring-brand bg-brand-tint' : 'border-line hover:border-line-control bg-surface'}`}
            >
              <SceneThumb scene={sc} className="w-full" />
              <span className="block mt-1.5 px-0.5 text-caption font-semibold text-text truncate">{sc.name}</span>
            </button>
          ))}
          <button
            onClick={() => {
              addScene();
              setPicked(true);
            }}
            className="rounded-control border border-dashed border-line-control flex flex-col items-center justify-center gap-1 min-h-[96px] text-caption text-text-secondary hover:text-text hover:border-text-tertiary"
          >
            <Plus size={16} /> 빈 장면으로 시작
          </button>
        </div>
        <Step n={3} done={keyReady} icon={<KeyRound size={16} />} title="스트림 키 넣기" desc={keyReady ? '스트림 키를 넣었어요. 기억하기를 켜 두면 다음에 다시 넣지 않아도 돼요.' : '방송 플랫폼(유튜브 등)에서 복사한 스트림 키를 넣어요. 이 PC에만 암호화해 기억할 수 있어요.'}>
          {!keyReady && <SBtn onClick={() => openSettings('stream')}>스트림 키 넣기</SBtn>}
        </Step>
        {!hasEngine && <p className="pl-12 text-micro text-text-tertiary">웹 화면에서는 [라이브 하기]를 흉내만 내요. 실제 송출은 설치형 프로그램에서 돼요.</p>}
      </div>
    </ChildWindow>
  );
}

function Step({ n, done, icon, title, desc, children }: { n: number; done: boolean; icon: ReactNode; title: string; desc: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-card border border-line bg-surface px-4 py-3">
      <span className={`mt-0.5 w-7 h-7 shrink-0 rounded-pill flex items-center justify-center text-caption font-bold ${done ? 'bg-success text-white' : 'bg-surface-raised text-text-secondary border border-line'}`}>{done ? <Check size={15} /> : n}</span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 text-body font-bold text-text">
          <span className="text-text-secondary">{icon}</span> {title}
        </div>
        <p className="mt-0.5 text-caption text-text-secondary">{desc}</p>
      </div>
      {children && <div className="shrink-0 self-center">{children}</div>}
    </div>
  );
}
