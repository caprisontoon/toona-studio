import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installKindColors } from './lib/kindColors';
import { AppErrorBoundary, installErrorLogging } from './components/AppErrorBoundary';
// 글꼴은 앱에 포함한다 (설치형이 오프라인에서도 같은 글꼴로 보이도록, CDN 사용 안 함)
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './index.css';
import { isLang, loadLanguage } from './i18n';
import { settingsStore } from './state/stores';

installKindColors();
installErrorLogging();

const root = createRoot(document.getElementById('root')!);
// #/overlay: OBS 브라우저 소스가 여는 위젯 화면 (편집기·서버 연결 없이 위젯만)
if (location.hash.startsWith('#/overlay')) {
  void import('./overlay/OverlayApp').then(({ OverlayApp }) => root.render(<OverlayApp />));
} else {
  // 화면 언어: 번역표를 먼저 불러온 뒤 그린다. 언어를 바꾸면 화면 전체를 다시 그린다 (열린 창·장면 같은 상태는 저장소에 있어 그대로)
  const lang = () => {
    const l = settingsStore.get().language;
    return isLang(l) ? l : 'ko';
  };
  void Promise.all([import('./App'), loadLanguage(lang()).catch(() => undefined)]).then(([{ default: App }]) => {
    const draw = () =>
      root.render(
        <StrictMode>
          <AppErrorBoundary key={lang()}>
            <App />
          </AppErrorBoundary>
        </StrictMode>,
      );
    draw();
    let shown = lang();
    settingsStore.subscribe(() => {
      const next = lang();
      if (next === shown) return;
      shown = next;
      // 늦게 끝난 이전 요청은 loadLanguage가 버린다. 번역표를 못 불러오면 한국어 그대로 다시 그린다
      void loadLanguage(next)
        .catch(() => (lang() === next ? loadLanguage('ko') : undefined))
        .then(() => {
          if (lang() === next) draw();
        });
    });
  });
}
