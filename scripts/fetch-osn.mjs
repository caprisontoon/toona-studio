// 방송 엔진(obs-studio-node, OSN) 받기: 스트림랩스가 공개 배포하는 윈도우용 빌드를 vendor/obs-studio-node에 푼다.
// 설치 파일을 만들 때(GitHub Actions 윈도우 러너) 쓴다. 이 폴더는 electron-builder가 resources/obs-studio-node로 넣는다.
// - 버전 고정: OSN 0.27.41 (Electron 43.7.6용, libobs 32.1.1). 앱의 Electron 버전과 같아야 한다.
// - OSN_SHA256 환경 변수가 있으면 받은 파일의 SHA-256을 확인한다. 없으면 값만 기록에 남긴다.
// 라이선스: GPL-2.0 (OBS Studio, obs-studio-node). 소스: github.com/stream-labs/obs-studio-node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const OSN_VERSION = '0.27.41';
const url = `https://s3-us-west-2.amazonaws.com/obsstudionodes3.streamlabs.com/osn-${OSN_VERSION}-release-win64.tar.gz`;
const vendor = path.resolve('vendor');
const dest = path.join(vendor, 'obs-studio-node');
const marker = path.join(dest, '.osn-version');

if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === OSN_VERSION) {
  console.log(`OSN ${OSN_VERSION}: 이미 받아 둠 (${dest})`);
  process.exit(0);
}

fs.mkdirSync(vendor, { recursive: true });
const tgz = path.join(vendor, `osn-${OSN_VERSION}.tar.gz`);
console.log(`OSN ${OSN_VERSION} 받는 중: ${url}`);
const res = await fetch(url);
if (!res.ok) throw new Error(`OSN 다운로드 실패: HTTP ${res.status}`);
const buf = Buffer.from(await res.arrayBuffer());
fs.writeFileSync(tgz, buf);
const sha = createHash('sha256').update(buf).digest('hex');
console.log(`크기 ${(buf.length / 1048576).toFixed(1)}MB, SHA-256 ${sha}`);
if (process.env.OSN_SHA256 && process.env.OSN_SHA256.toLowerCase() !== sha) throw new Error(`SHA-256이 다릅니다 (기대 ${process.env.OSN_SHA256})`);

fs.rmSync(dest, { recursive: true, force: true });
// 윈도우 10+ 와 리눅스 모두 tar가 있다. 압축 안 맨 위 폴더가 obs-studio-node다
// (C:\ 같은 경로를 원격 주소로 읽는 tar가 있어 vendor 폴더 안에서 파일 이름만 넘긴다)
execFileSync('tar', ['-xzf', path.basename(tgz)], { cwd: vendor, stdio: 'inherit' });
fs.rmSync(tgz);
if (!fs.existsSync(path.join(dest, 'obs_studio_client.node'))) throw new Error('obs_studio_client.node가 없습니다 (압축 구성 확인)');
fs.writeFileSync(marker, OSN_VERSION);
const files = fs.readdirSync(dest);
console.log(`풀었습니다: ${dest} (${files.length}개 항목: ${files.slice(0, 12).join(', ')}…)`);
