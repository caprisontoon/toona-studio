import pefile, capstone, pickle, sys, struct
pe=pefile.PE(sys.argv[1]); base=pe.OPTIONAL_HEADER.ImageBase
calls,thunk=pickle.load(open(sys.argv[2],'rb'))
start=int(sys.argv[3],16); end=int(sys.argv[4],16)
rva=start-base; data=pe.get_data(rva, end-start)
iat={imp.address:imp.name.decode() for d in pe.DIRECTORY_ENTRY_IMPORT for imp in d.imports if imp.name}
md=capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64); md.detail=False
for ins in md.disasm(data, start):
    note=''
    if ins.mnemonic=='call' and ins.op_str.startswith('0x'):
        t=int(ins.op_str,16); note=thunk.get(t,'')
    if 'rip' in ins.op_str:
        try:
            disp=int(ins.op_str.split('rip')[1].split(']')[0].replace(' ',''),16) if '+ 0x' in ins.op_str or '- 0x' in ins.op_str else 0
            sign=-1 if '- 0x' in ins.op_str else 1
            tgt=ins.address+ins.size+sign*int(ins.op_str.split('0x')[-1].split(']')[0],16)
            note=iat.get(tgt, hex(tgt))
        except Exception: pass
    print(f"{ins.address:x}: {ins.mnemonic} {ins.op_str}  {('; '+note) if note else ''}")
