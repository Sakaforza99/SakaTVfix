from pathlib import Path
import sys, zipfile, hashlib
src,dst=map(Path,sys.argv[1:]); here=Path(__file__).parent
files={'assets/js/saka-rectv-embedded.js': 'saka-rectv-embedded.js', 'assets/saka-embedded/plugins/CricifyProvider.cs3': 'CricifyProvider.cs3'}
with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst,'w',allowZip64=False) as b:
    assert set(files)<=set(a.namelist())
    for i in a.infolist():
        data=(here/files[i.filename]).read_bytes() if i.filename in files else a.read(i.filename)
        i.extra=b''
        b.writestr(i,data,compress_type=i.compress_type,compresslevel=6 if i.compress_type==8 else None)
with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst) as b:
    assert b.testzip() is None
    assert set(a.namelist())==set(b.namelist())
    assert {n for n in a.namelist() if hashlib.sha256(a.read(n)).digest()!=hashlib.sha256(b.read(n)).digest()}==set(files)
print('Previous UI and Cricify fixes restored.')
