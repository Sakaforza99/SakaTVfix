from pathlib import Path
import sys, zipfile, hashlib, re
host,out=map(Path,sys.argv[1:3]); name='assets/saka-embedded/engine.apk'
with zipfile.ZipFile(host) as a,zipfile.ZipFile(out) as b:
    assert b.testzip() is None
    allowed=lambda n: n.startswith('META-INF/') and (n.upper().endswith(('.RSA','.DSA','.EC','.SF')) or n.upper()=='META-INF/MANIFEST.MF')
    assert set(a.namelist())-{n for n in a.namelist() if allowed(n)}==set(b.namelist())
    changed=[n for n in b.namelist() if hashlib.sha256(a.read(n)).digest()!=hashlib.sha256(b.read(n)).digest()]
    assert changed==[name], changed
    print('Verified: only embedded engine bytes changed; other assets and dex files unchanged.')
