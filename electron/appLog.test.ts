import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appLog, initAppLog, maskLog } from './appLog';

describe('오류 기록', () => {
  it('비밀값처럼 보이는 것은 가린다 (스트림 키·토큰·해시)', () => {
    expect(maskLog('rtmp://a.rtmp.youtube.com/live2/abcd-efgh-1234-ijkl-5678')).not.toContain('abcd-efgh-1234-ijkl-5678');
    expect(maskLog('key=live_12345678 token: xyz')).toBe('key=*** token: ***');
    expect(maskLog('hash a1b2c3d4e5f6a7b8c9d0e1f2 끝')).toContain('***');
    // 일반 문장·함수 이름은 그대로
    expect(maskLog('화면 프로세스 종료: crashed · 코드 1 at processTicksAndRejections')).toBe('화면 프로세스 종료: crashed · 코드 1 at processTicksAndRejections');
  });
  it('날짜별 파일에 남기고 오래된 파일은 지운다', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toona-log-'));
    const old = path.join(dir, 'studio-2000-01-01.log');
    fs.writeFileSync(old, 'x');
    fs.utimesSync(old, new Date(2000, 0, 1), new Date(2000, 0, 1));
    initAppLog(dir);
    expect(fs.existsSync(old)).toBe(false);
    appLog('info', '시험', { a: 1 });
    const files = fs.readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, files[0]), 'utf8')).toMatch(/\[info\] 시험 \{"a":1\}/);
  });
});
