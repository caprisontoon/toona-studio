/** 글자(JSON)를 파일로 내려받기. 설치형에서는 저장할 자리를 묻는 창이 뜬다 */
export function downloadJson(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
