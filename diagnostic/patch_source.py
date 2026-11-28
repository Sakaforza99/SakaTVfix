from pathlib import Path
import sys, hashlib
root=Path(sys.argv[1]); target=root / "app/src/main/java/com/lagradost/cloudstream3/SakaLocalBridge.kt"
assert hashlib.sha256(target.read_bytes()).hexdigest()=='833c4161c9a7338b74468ef0ebb3bf0bd7a5be402427ad7ebde45ff6772ddc6b', "Unexpected engine source"
target.write_bytes((Path(__file__).parent / "SakaLocalBridge.kt").read_bytes())
