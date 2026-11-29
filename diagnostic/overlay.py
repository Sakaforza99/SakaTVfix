from pathlib import Path
import sys, zipfile, hashlib
src,dst=map(Path,sys.argv[1:]); here=Path(__file__).parent
files={'assets/js/saka-rectv-embedded.js': 'saka-rectv-embedded.js', 'assets/saka-embedded/plugins/CricifyProvider.cs3': 'CricifyProvider.cs3'}

def once(s,a,b):
    if s.count(a)!=1: raise ValueError('Unexpected host code: '+a[:100])
    return s.replace(a,b,1)

def main_patch(data):
    s=data.decode('utf-8')
    start=s.index('function showChannelName(reason) {')
    end=s.index('\nfunction hideChannelName()',start)
    f=s[start:end]
    f=once(f,'var vod = sakaCurrentVodModule();',"var vod = sakaCurrentVodModule();\n    var pluginLive = window.SakaRekTV && window.SakaRekTV.liveInfo && window.SakaRekTV.liveInfo();\n    if(pluginLive && window.SakaRekTV.showPortraitLiveInfo()) return true;")
    f=once(f,'iCurrentChannel === false && !vod','iCurrentChannel === false && !vod && !pluginLive')
    f=once(f,'var iNext = vod ? false : getNextChannelNum(), iPrev = vod ? false : getPrevChannelNum();','var iNext = (vod || pluginLive) ? false : getNextChannelNum(), iPrev = (vod || pluginLive) ? false : getPrevChannelNum();')
    f=once(f,"var sChannelNumberLogo = vod ? '' :", "var sChannelNumberLogo = pluginLive ? pluginLive.number : vod ? '' :")
    f=once(f,'if( !vod ) loadChannelEpg(iCurrentChannel); else bChannelHasEpg=false;', 'if( !vod && !pluginLive ) loadChannelEpg(iCurrentChannel); else bChannelHasEpg=false;')
    f=once(f,'oChannelGroup.textContent = sCurrentChannelGroup;', 'oChannelGroup.textContent = pluginLive ? pluginLive.group : sCurrentChannelGroup;')
    f=once(f,"oPrevChannel.textContent = '';", "oPrevChannel.textContent = pluginLive ? pluginLive.prev : '';")
    f=once(f,"oNextChannel.textContent = '';", "oNextChannel.textContent = pluginLive ? pluginLive.next : '';")
    return (s[:start]+f+s[end:]).encode('utf-8')

def epg_patch(data):
    s=data.decode('utf-8')
    a="function info(){\n var target=$('st-info-line');if(!target)return;\n target.textContent='';"
    return once(s,a,a+"\n if(w.SakaRekTV&&w.SakaRekTV.liveInfo&&w.SakaRekTV.liveInfo()){target.appendChild(node('div','EPG bilgisi yok.','st-info-now'));w.bChannelHasEpg=false;return;}").encode('utf-8')
transforms={'assets/js/main.js':main_patch,'assets/js/saka-epg.js':epg_patch}
with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst,'w',allowZip64=False) as b:
    assert (set(files)|set(transforms))<=set(a.namelist())
    expected=set()
    for i in a.infolist():
        original=a.read(i.filename)
        data=(here/files[i.filename]).read_bytes() if i.filename in files else transforms[i.filename](original) if i.filename in transforms else original
        if original!=data: expected.add(i.filename)
        i.extra=b''
        b.writestr(i,data,compress_type=i.compress_type,compresslevel=6 if i.compress_type==8 else None)
with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst) as b:
    assert b.testzip() is None
    assert set(a.namelist())==set(b.namelist())
    assert {n for n in a.namelist() if hashlib.sha256(a.read(n)).digest()!=hashlib.sha256(b.read(n)).digest()}==expected
print('Plugin UI, Cricify and live channel OSD restored.')
