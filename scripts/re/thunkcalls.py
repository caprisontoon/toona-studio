# 썽크(jmp [IAT])를 부르는 E8 call 위치 찾기 → 같은 함수에서 같이 부르는 것 묶기
import pefile, struct, sys, collections
pe=pefile.PE(sys.argv[1]); base=pe.OPTIONAL_HEADER.ImageBase
text=[s for s in pe.sections if s.Name.startswith(b'.text')][0]; data=text.get_data(); va0=base+text.VirtualAddress
iat={imp.address:imp.name.decode() for d in pe.DIRECTORY_ENTRY_IMPORT for imp in d.imports if imp.name}
# 모든 jmp [rip+x] 썽크
thunk={}
for i in range(len(data)-6):
    if data[i]==0xFF and data[i+1]==0x25:
        t=va0+i+6+struct.unpack_from('<i',data,i+2)[0]
        if t in iat: thunk[va0+i]=iat[t]
calls=collections.defaultdict(list)
for i in range(len(data)-5):
    if data[i]==0xE8:
        t=va0+i+5+struct.unpack_from('<i',data,i+1)[0]
        if t in thunk: calls[thunk[t]].append(va0+i)
for n in sys.argv[2].split(','): print(n, [hex(x) for x in calls.get(n,[])][:20])
import pickle; pickle.dump((dict(calls),thunk),open(sys.argv[3],'wb'))
