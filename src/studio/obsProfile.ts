// OBS 프로필(설정 파일) → 투네이션 스튜디오 송출·녹화 설정. 순수 함수만 (화면은 SettingsFileWindow.tsx).
// OBS 메뉴 › 프로필 › 내보내기로 만든 폴더(또는 %APPDATA%\obs-studio\basic\profiles\<이름>)에 있는 파일:
// - basic.ini          해상도·FPS·비트레이트·인코더·녹화
// - service.json       송출 서비스·서버·스트림 키
// - streamEncoder.json 출력 방식이 '고급'일 때의 인코더 설정 (비트레이트)
// 장면은 여기에 없다 → 장면 모음(.json)은 obsImport.ts.
// 스트림 키는 streamKey로 따로 돌려준다: 요약·경고·기록에 섞이지 않게 (보안).
import { isRtmpUrl } from './streamTargets';
import { normalizeRecord } from './engineSpec';
import type { RecordSettings, StreamSettings } from './store';

/** 프로필 폴더에서 읽는 파일 (나머지는 열지 않는다) */
export const PROFILE_FILES = ['basic.ini', 'service.json', 'streamEncoder.json'] as const;
export type ProfileFile = (typeof PROFILE_FILES)[number];

export interface ObsProfile {
  name: string;
  stream: Partial<Pick<StreamSettings, 'platform' | 'server' | 'resolution' | 'fps' | 'bitrate' | 'encoder'>>;
  record: Partial<RecordSettings>;
  /** 스트림 키 (없으면 빈 문자열). 화면에 보여 주거나 저장하지 않는다 */
  streamKey: string;
  /** OBS 기본(캔버스) 해상도. 장면 모음을 같이 가져올 때 위치 계산에 쓴다 */
  canvas?: { width: number; height: number };
  warnings: string[];
}

type Ini = Record<string, Record<string, string>>;

/** OBS ini 읽기: [구역] 아래 이름=값. 값의 \\ · \n · \r은 OBS가 바꿔 적은 것이라 되돌린다 */
export function parseIni(text: string): Ini {
  const out: Ini = {};
  let section = '';
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === ';' || line[0] === '#') continue;
    const head = /^\[(.+)\]$/.exec(line);
    if (head) {
      section = head[1];
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0) (out[section] ??= {})[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/\\([\\nr])/g, (_, c: string) => (c === 'n' ? '\n' : c === 'r' ? '\r' : '\\'));
  }
  return out;
}

/** OBS 인코더 이름 → 우리 인코더. 간단 출력은 짧은 이름(nvenc), 고급 출력은 플러그인 id(obs_nvenc_h264_tex) */
export function encoderFromObs(id: string): StreamSettings['encoder'] {
  if (/nvenc/i.test(id)) return 'nvenc';
  if (/qsv/i.test(id)) return 'qsv';
  if (/amd|amf/i.test(id)) return 'amf';
  if (/x264/i.test(id)) return 'x264';
  return 'auto';
}

function fpsOf(v: Record<string, string>): number {
  if (v.FPSType === '1') return Number(v.FPSInt);
  if (v.FPSType === '2') return Number(v.FPSNum) / Number(v.FPSDen);
  return parseFloat(v.FPSCommon ?? '');
}

const json = (text: string | undefined): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse((text ?? '').replace(/^\uFEFF/, ''));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** 녹화 형식: '조각 MP4'(fragmented_mp4)·'하이브리드 MP4'(hybrid_mp4) 같은 이름은 같은 확장자로 */
const formatOf = (v: string | undefined) => (['mp4', 'mkv', 'mov', 'flv'] as const).find((f) => (v ?? '').toLowerCase().endsWith(f));

/** 프로필 파일들 → 설정. OBS 프로필이 아니면 null */
export function parseObsProfile(files: Partial<Record<ProfileFile, string>>): ObsProfile | null {
  const ini = parseIni(files['basic.ini'] ?? '');
  const service = json(files['service.json']);
  const hasIni = !!(ini.Video || ini.Output || ini.SimpleOutput || ini.AdvOut);
  const svc = service.settings && typeof service.settings === 'object' ? (service.settings as Record<string, unknown>) : null;
  if (!hasIni && !svc) return null;

  const warnings: string[] = [];
  const stream: ObsProfile['stream'] = {};
  const record: Partial<RecordSettings> = {};
  let canvas: ObsProfile['canvas'];

  if (hasIni) {
    const video = ini.Video ?? {};
    const base = { width: Number(video.BaseCX), height: Number(video.BaseCY) };
    if (base.width > 0 && base.height > 0) canvas = base;

    const h = Number(video.OutputCY);
    const w = Number(video.OutputCX);
    if (w > 0 && h > 0) {
      stream.resolution = h >= 900 ? '1920x1080' : '1280x720';
      if (stream.resolution !== `${w}x${h}`) warnings.push(`출력 해상도 ${w}×${h}는 없어서 ${stream.resolution.replace('x', '×')}로 맞춰요.`);
    }
    const fps = fpsOf(video);
    if (fps > 0) {
      stream.fps = fps >= 45 ? 60 : 30;
      // 29.97·59.94는 사실상 30·60이라 알리지 않는다
      if (Math.abs(fps - stream.fps) > 0.1) warnings.push(`${Math.round(fps * 100) / 100}fps는 없어서 ${stream.fps}fps로 맞춰요.`);
    }

    // 출력 방식(간단/고급)에 따라 값이 있는 구역이 다르다
    const adv = ini.Output?.Mode === 'Advanced';
    const o = (adv ? ini.AdvOut : ini.SimpleOutput) ?? {};
    const bitrate = Number(adv ? json(files['streamEncoder.json']).bitrate : o.VBitrate);
    if (bitrate > 0) stream.bitrate = Math.max(500, Math.min(50000, Math.round(bitrate)));
    else if (adv) warnings.push('비트레이트를 찾지 못했어요. 프로필 폴더의 streamEncoder.json도 함께 골라 주세요.');
    const enc = adv ? o.Encoder : o.StreamEncoder;
    if (enc) {
      stream.encoder = encoderFromObs(enc);
      if (/hevc|av1/i.test(enc)) warnings.push('HEVC·AV1 송출은 아직 없어서 같은 그래픽카드의 H.264로 바꿔요.');
    }

    const format = formatOf(o.RecFormat2 ?? o.RecFormat);
    if (format) record.format = format;
    else if (o.RecFormat2 ?? o.RecFormat) warnings.push('녹화 형식은 옮기지 못해서 지금 설정을 그대로 써요.');
    const folder = adv ? o.RecFilePath : o.FilePath;
    if (folder) record.folder = folder;
    if (!adv && o.RecQuality) record.quality = o.RecQuality === 'Lossless' ? 'lossless' : o.RecQuality === 'HQ' ? 'higher' : 'high';
    if (Number(o.RecRBTime) > 0) record.replaySeconds = Number(o.RecRBTime);
    if (adv && o.RecSplitFile === 'true' && (o.RecSplitFileType ?? 'Time') === 'Time') record.splitMinutes = Number(o.RecSplitFileTime) || 15;
  }

  let streamKey = '';
  if (svc) {
    const type = str(service.type);
    if (type === 'whip_custom') warnings.push('WebRTC(WHIP) 송출은 기본 송출로 옮길 수 없어요. 설정 › 송출의 함께 송출에 넣어 주세요.');
    else {
      const name = str(svc.service);
      const server = str(svc.server);
      const youtube = /^youtube/i.test(name);
      stream.platform = youtube ? 'youtube' : 'custom';
      if (isRtmpUrl(server)) stream.server = server;
      else if (youtube) stream.server = 'rtmp://a.rtmp.youtube.com/live2';
      else {
        // 다른 플랫폼 키가 지금 서버(유튜브 등)로 나가지 않게 주소를 비운다
        stream.server = '';
        warnings.push(`${name || '송출 서비스'}의 서버 주소가 파일에 없어요. 설정 › 송출에서 주소를 넣어 주세요.`);
      }
      streamKey = str(svc.key);
      if (svc.use_auth === true) warnings.push('송출 서버의 아이디·비밀번호 로그인은 옮기지 못해요.');
    }
  }
  // 값 범위는 저장된 설정과 같은 규칙으로 맞춘다 (들어 있던 칸만)
  const clean = normalizeRecord(record);
  const recordOut = Object.fromEntries(Object.keys(record).map((k) => [k, clean[k as keyof RecordSettings]])) as Partial<RecordSettings>;
  return { name: ini.General?.Name ?? '', stream, record: recordOut, streamKey, canvas, warnings };
}
