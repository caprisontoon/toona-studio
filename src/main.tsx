import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installKindColors } from './lib/kindColors';
import { AppErrorBoundary, installErrorLogging } from './components/AppErrorBoundary';
// 글꼴은 앱에 포함한다 (설치형이 오프라인에서도 같은 글꼴로 보이도록, CDN 사용 안 함)
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './index.css';

installKindColors();
installErrorLogging();

const root = createRoot(document.getElementById('root')!);
// #/overlay: OBS 브라우저 소스가 여는 위젯 화면 (편집기·서버 연결 없이 위젯만)
if (location.hash.startsWith('#/overlay')) {
  void import('./overlay/OverlayApp').then(({ OverlayApp }) => root.render(<OverlayApp />));
} else {
  void import('./App').then(({ default: App }) =>
    root.render(
      <StrictMode>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </StrictMode>,
    ),
  );
}
