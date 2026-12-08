# obs64.exe(OSN 서버)에서 특정 obs.dll 함수를 부르는 곳 찾기 + 그 함수 디스어셈블
import sys, pefile, capstone, struct
path = sys.argv[1]; names = sys.argv[2].split(',')
pe = pefile.PE(path, fast_load=False)
base = pe.OPTIONAL_HEADER.ImageBase
iat = {}
for d in pe.DIRECTORY_ENTRY_IMPORT:
    for imp in d.imports:
        if imp.name: iat[imp.address] = imp.name.decode()
want = {a: n for a, n in iat.items() if n in names}
text = [s for s in pe.sections if s.Name.startswith(b'.text')][0]
data = text.get_data(); va0 = base + text.VirtualAddress
hits = {}
for i in range(len(data) - 6):
    if data[i] == 0xFF and data[i+1] == 0x15:
        disp = struct.unpack_from('<i', data, i+2)[0]
        tgt = va0 + i + 6 + disp
        if tgt in want: hits.setdefault(want[tgt], []).append(va0 + i)
for n in names: print(n, [hex(x) for x in hits.get(n, [])])
