// 방송 도우미가 먼저 알리기 (앱이 켜질 때 App.tsx에서 시작).
// - 방송 시작·끝을 기록하고(lastLive), 끝나면 정리 카드를 띄운다 (에이전트 ⋯ › 방송이 끝나면 정리)
// - 방송 중 마이크가 1분 넘게 꺼져 있으면 오른쪽 아래 알림 카드 [마이크 켜기] (자리 비움 중엔 알리지 않음)
import { micReminderDue } from './agentBrain';
import { showRecap } from './agent';
import { api, dataStore } from '../state/app';
import { micChannel, studioStore } from './store';

export function initAgentWatch() {
  let wasLive = false;
  let mutedSince: number | null = null;
  let reminded = false;
  const unsub = studioStore.subscribe(() => {
    const s = studioStore.get();
    const live = s.live.state === 'live';
    // wasLive를 먼저 바꾼다 (아래 set이 이 함수를 다시 부르므로)
    const started = live && !wasLive;
    const ended = !live && wasLive && (s.live.state === 'off' || s.live.state === 'stopping');
    wasLive = live;
    const muted = micChannel(s).muted;
    if (!muted) {
      mutedSince = null;
      reminded = false;
    } else if (mutedSince === null || started) {
      // 꺼진 시간은 방송을 시작한 때부터 센다 (방송 전에 꺼 둔 마이크를 시작하자마자 알리지 않게)
      mutedSince = Date.now();
      if (started) reminded = false;
    }
    if (started) studioStore.set({ lastLive: { since: s.live.state === 'live' ? s.live.since : Date.now(), until: null } });
    if (ended) {
      // 자리 비움 중에 방송이 끝나면 꺼 둔 마이크·알림을 원래대로 (다음 방송이 알림 멈춤으로 시작하지 않게)
      const away = s.away;
      if (away) {
        if (!away.micMuted) studioStore.set((st) => ({ mixer: st.mixer.map((c) => (c.kind === 'mic' ? { ...c, muted: false } : c)) }));
        if (!away.alertsPaused && dataStore.get().paused.alert) api.togglePause('alert');
      }
      studioStore.set((st) => ({ lastLive: st.lastLive ? { ...st.lastLive, until: Date.now() } : null, away: null }));
      if (studioStore.get().agentPrefs.recap) {
        setTimeout(() => {
          showRecap(true);
          studioStore.set({ dock: { open: true, tab: 'agent' } });
        }, 600);
      }
    }
  });
  const timer = setInterval(() => {
    const s = studioStore.get();
    if (!micReminderDue({ live: s.live.state === 'live', away: !!s.away, enabled: s.agentPrefs.micReminder, mutedSince, reminded, now: Date.now() })) return;
    reminded = true;
    if (s.notice) return;
    studioStore.set({ notice: { id: `mic${Date.now()}`, title: '마이크가 꺼져 있어요', text: '1분 넘게 마이크가 꺼진 채로 방송 중이에요. 일부러 끈 게 아니라면 켜 주세요.', actions: ['mic'] } });
  }, 5000);
  return () => {
    unsub();
    clearInterval(timer);
  };
}
