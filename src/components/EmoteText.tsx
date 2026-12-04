import { Fragment } from 'react';
import { useData } from '../lib/hooks';

/** 메시지 속 이모티콘 표기: 트위치 #emote:<숫자>, 치지직 {:emojiId:} (기존 리모컨과 같은 규칙) */
const TOKEN = /(#emote:[0-9]+|\{:[a-zA-Z0-9]+_?[a-zA-Z0-9]+:\})/g;

export function splitEmotes(text: string, emojis: Record<string, string>): ({ type: 'text'; text: string } | { type: 'img'; src: string; alt: string })[] {
  return text
    .split(TOKEN)
    .filter((s) => s !== '')
    .map((s) => {
      const tw = /^#emote:([0-9]+)$/.exec(s);
      if (tw) return { type: 'img' as const, src: `https://static-cdn.jtvnw.net/emoticons/v1/${tw[1]}/1.0`, alt: s };
      const cz = /^\{:([a-zA-Z0-9_]+):\}$/.exec(s);
      if (cz && emojis[cz[1]]) return { type: 'img' as const, src: emojis[cz[1]], alt: s };
      return { type: 'text' as const, text: s };
    });
}

/** 후원 메시지를 이모티콘 그림과 함께 보여 준다 */
export function EmoteText({ text }: { text: string }) {
  const emojis = useData((d) => d.emojis);
  if (!TOKEN.test(text)) return <>{text}</>;
  TOKEN.lastIndex = 0;
  return (
    <>
      {splitEmotes(text, emojis).map((p, i) =>
        p.type === 'text' ? <Fragment key={i}>{p.text}</Fragment> : <img key={i} src={p.src} alt={p.alt} className="inline-block h-5 w-auto align-middle mx-0.5" />,
      )}
    </>
  );
}
