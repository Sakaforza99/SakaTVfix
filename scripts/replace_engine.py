from pathlib import Path
import sys, zipfile, hashlib, re
host, engine, output = map(Path, sys.argv[1:4])
engine_bytes = engine.read_bytes()
with zipfile.ZipFile(engine) as e:
    assert e.testzip() is None, 'Invalid engine APK'
    dex = [e.read(n) for n in e.namelist() if re.fullmatch(r'classes[0-9]*\.dex', n)]
    assert any(b'requiresResources' in d for d in dex)
    assert not any('Kaynak dosyası gerektiren eklenti desteklenmiyor'.encode() in d for d in dex), 'Old resource rejection still present'
    assert any(b'setResources' in d for d in dex), 'Resource setter missing'
with zipfile.ZipFile(host) as src, zipfile.ZipFile(output,'w',allowZip64=False) as dst:
    name='assets/saka-embedded/engine.apk'
    assert src.namelist().count(name)==1
    assert hashlib.sha256(src.read(name)).hexdigest()=="e84de081ec5207e95182758fd671af36498c53e5683228335e0729ed719ddf0b", 'Unexpected original engine'
    for info in src.infolist():
        if info.filename.startswith('META-INF/') and (info.filename.upper().endswith(('.RSA','.DSA','.EC','.SF')) or info.filename.upper()=='META-INF/MANIFEST.MF'):
            continue
        data = engine_bytes if info.filename==name else src.read(info.filename)
        info.extra=b''
        dst.writestr(info,data,compress_type=info.compress_type,compresslevel=9 if info.compress_type==zipfile.ZIP_DEFLATED else None)
