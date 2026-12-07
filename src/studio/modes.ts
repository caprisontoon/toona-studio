// 가로/세로 모드 ↔ 스튜디오 모드 규칙 (스트림랩스 데스크톱과 같게, 분석: docs/studio/설치파일-분석.md §4)
//
// 스트림랩스 데스크톱(app/services/transitions.ts enableStudioMode, components-react/shared/DualOutputToggle.tsx,
// DisplayToggle.tsx, sidebar/FeaturesNav.tsx, services/dual-output/dual-output.ts)의 규칙:
//   1. 두 모드는 동시에 켤 수 없다.
//      - 가로/세로 모드에서 스튜디오 모드를 켜려 하면 막고 알린다 ("가로/세로 모드에서는 스튜디오 모드를 쓸 수 없음").
//      - 스튜디오 모드에서 가로/세로 모드를 켜려 하면 막고, "스튜디오 모드를 끄세요" 창에 [스튜디오 모드 끄기]를 준다.
//   2. 방송 중에는 가로/세로 모드를 바꿀 수 없다 (스튜디오 모드는 방송 중에도 켜고 끌 수 있다).
//      프리즘 라이브처럼 녹화·리플레이 버퍼·가상 카메라 중에도 막는다 (출력 화면 크기가 바뀌므로, docs/studio/프리즘라이브-분석.md §1).
//   3. 장면 컬렉션을 바꾸면 스튜디오 모드를 끈다 (store.ts switchCollection).
// 규칙 판단(순수 함수)은 위에, 화면 알림까지 하는 함수는 아래에 둔다. 시험: modes.test.ts
import { api } from '../state/app';
import { setStudioMode, studioStore, type StudioState } from './store';

type ModeState = Pick<StudioState, 'dualOutput' | 'studioMode'> & {
  live: Pick<StudioState['live'], 'state'>;
  recording?: StudioState['recording'];
  replay?: StudioState['replay'];
  vcam?: StudioState['vcam'];
};

export type StudioModeBlock = 'dual-output' | null;
export type DualOutputBlock = 'live' | 'output' | 'studio-mode' | null;

/** 녹화·리플레이 버퍼·가상 카메라 중 하나라도 켜져 있는지 */
export const outputsBusy = (s: Pick<ModeState, 'recording' | 'replay' | 'vcam'>) => !!s.recording || (!!s.replay && s.replay !== 'off') || (!!s.vcam && s.vcam !== 'off');

/** 스튜디오 모드를 켤 수 없는 이유 (끄기는 늘 된다) */
export function studioModeBlock(s: ModeState, on: boolean): StudioModeBlock {
  if (on && !s.studioMode && s.dualOutput) return 'dual-output';
  return null;
}

/** 가로/세로 모드를 바꿀 수 없는 이유 */
export function dualOutputBlock(s: ModeState, on: boolean): DualOutputBlock {
  if (on === s.dualOutput) return null;
  if (s.live.state !== 'off') return 'live';
  if (outputsBusy(s)) return 'output';
  if (on && s.studioMode) return 'studio-mode';
  return null;
}

export const MODE_MESSAGES = {
  studioInDual: '가로/세로 모드에서는 스튜디오 모드를 쓸 수 없어요. 가로/세로 모드를 끄면 켤 수 있어요.',
  dualWhileLive: '방송 중에는 가로/세로 모드를 바꿀 수 없어요. 방송을 끝낸 뒤에 바꿔 주세요.',
  dualWhileOutput: '녹화·리플레이 버퍼·가상 카메라를 쓰는 중에는 가로/세로 모드를 바꿀 수 없어요. 끈 뒤에 바꿔 주세요.',
} as const;

/** 스튜디오 모드 켜기/끄기 (위쪽 메뉴·제어 창·단축키). 막히면 알리고 false */
export function requestStudioMode(on: boolean): boolean {
  const block = studioModeBlock(studioStore.get(), on);
  if (block === 'dual-output') {
    api.toast(MODE_MESSAGES.studioInDual, 'error', 3000);
    return false;
  }
  setStudioMode(on);
  return true;
}

/** 가로/세로 모드 켜기/끄기 (위쪽 메뉴). 스튜디오 모드가 켜져 있으면 끄기를 권하는 창을 띄운다 */
export function requestDualOutput(on: boolean): boolean {
  const block = dualOutputBlock(studioStore.get(), on);
  if (block === 'live' || block === 'output') {
    api.toast(block === 'live' ? MODE_MESSAGES.dualWhileLive : MODE_MESSAGES.dualWhileOutput, 'error', 3000);
    return false;
  }
  if (block === 'studio-mode') {
    studioStore.set({ modeConflict: true });
    return false;
  }
  studioStore.set({ dualOutput: on });
  return true;
}
