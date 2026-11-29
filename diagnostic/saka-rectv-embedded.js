/* SakaTV's embedded catalog. The host owns providers, item IDs and playback links. */
(function (w, d) {
'use strict';

var nativeKey = '', serial = 0, inFlight = null, queue = [], panelTime = 0, panelPending = false;
var plugins = [], plugin = null, providers = [], provider = '', sections = [], pages = [];
var root, nav, tools, scroller, sheet, wordmark, artwork, open = false, version = 0;
var view, trail = [], dialog = null, returnStream = null, rows = null, layoutFrame = 0;
var restoreCard = false, inputLatch = {}, entering = false, swipe = null, suppressClickUntil = 0;
var rowLookup = null, resizeFrame = 0, pendingFocusKey = "";
var choicePanel = null, playerList = null, exitToGroups = false, headSearch, homeTV = false;
var browseMemory=null, reopenPlugin=false, groupReturn=null, searchTimer=0;
var zapPending=null, autoLiveDock=false, liveTouch=null;
var pluginCover=null,pluginCoverTimer=0,pluginCoverChannel=null,portraitInfo=null,portraitInfoTimer=0;
var providerHints=Object.create(null);
var clownConfigKnown=false, clownSelection=null, clownRequest='', clownSent='', clownBusy='', clownRetryAt=0;
function clownMode(){return !!plugin&&plugin.id==='ClownIPTVProvider';}
function clownSections(){return sections.filter(function(s){return typeof s.name==='string'&&s.name.trim()&&(clownSelection===null||clownSelection.indexOf(s.name.trim())>=0);});}
function clownList(v){return !!v&&v.type==='list'&&clownMode();}
function clownFilter(){
  if(!open||!clownMode()||!view)return;
  var q=fold(view.draft||'').trim();
  each(scroller.querySelectorAll('[data-clown-filter]'),function(n){n.hidden=!!q&&fold(n.getAttribute('data-clown-filter')).indexOf(q)<0;n.style.display=n.hidden?'none':'';});
  rows=null;rowLookup=null;
}
function sendClownGroups(){
  var token=clownRequest;
  if(!clownMode()||!provider||!sections.length||!token||clownSent===token||clownBusy||Date.now()<clownRetryAt||!w.fetch)return;
  var names=sections.map(function(s){return String(s.name||'').trim();}).filter(function(n,i,a){return n&&n.length<=120&&a.indexOf(n)===i;}).slice(0,500);
  if(!names.length)return;
  clownBusy=token;
  var controller=typeof w.AbortController==='function'?new w.AbortController():null;
  var timer=w.setTimeout(function(){if(controller)controller.abort();},10000);
  var opts={method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:token,names:names})};if(controller)opts.signal=controller.signal;
  w.fetch(PANEL_URL+'?clown_snapshot=1',opts).then(function(r){if(r.status===409){clownSent=token;return;}if(!r.ok)throw Error('HTTP '+r.status);return r.json().then(function(x){if(!x.ok)throw Error('Snapshot failed');clownSent=token;});}).catch(function(){clownRetryAt=Date.now()+30000;}).then(function(){w.clearTimeout(timer);clownBusy='';});
}
function clownBackGroup(){if(!clownMode()||!view||view.type!=='list')return false;var h=trail.filter(function(v){return v.type==='home';})[0]||make('home');trail=[];display(h);return true;}

var NETFLIX_ALT_ID='HdFilmCehennemi2';
var TV_ID='__saka_live_tv', TV_SOURCE_ID='RecTVBC', tvGroup={id:TV_ID,name:'TV'}, tvHome=null;
// Set true to restore the separate legacy Netflix catalog.
w.SakaLegacyNetflixEnabled = false;
function netflixReplacement(id){return !w.SakaLegacyNetflixEnabled && id===TV_SOURCE_ID;}
function groupRowId(id){return netflixReplacement(id)?'saka-film-group':'saka-plugin-'+id;}
function displayName(p){var c=displayConfig(p.id);return c&&typeof c.displayName==='string'&&c.displayName.trim()?c.displayName.trim().slice(0,180):netflixReplacement(p.id)?'Netflix':p.name;}
var PANEL_URL='https://sakatv.serv00.net/eklenti_panel.php', panelPresentation={}, tvOrder=[], tvRanks=Object.create(null), panelFetch=false, presentationTime=0, tvGroupPosition='end', snapshotRequest='', snapshotBusy='', snapshotSent='', snapshotRetryAt=0;
function displayConfig(id){return Object.prototype.hasOwnProperty.call(panelPresentation,id)?panelPresentation[id]:null;}
function logoAddress(id){var c=displayConfig(id),logo=c&&c.logo;return typeof logo==='string'&&/^[a-f0-9]{64}\.(png|jpg|webp)$/.test(logo)?PANEL_URL+'?logo='+encodeURIComponent(logo):'';}
function loadPanelPresentation(){
  if(panelFetch||!w.fetch)return;panelFetch=true;presentationTime=Date.now();
  var controller=typeof w.AbortController==='function'?new w.AbortController():null;
  var timer=w.setTimeout(function(){if(controller)controller.abort();},10000);
  var init={cache:'no-store',credentials:'omit'};if(controller)init.signal=controller.signal;
  w.fetch(PANEL_URL+'?api=1',init).then(function(r){if(!r.ok)throw Error('HTTP '+r.status);return r.json();}).then(function(data){
    if(!data||!Array.isArray(data.enabledIds))return;
    var next=data.presentation&&typeof data.presentation==='object'&&!Array.isArray(data.presentation)?data.presentation:{};
    var order=Array.isArray(data.tvChannelOrder)?data.tvChannelOrder.filter(function(n){return typeof n==='string'&&n.length<=300;}).slice(0,3000):[];
    var changed=JSON.stringify(next)!==JSON.stringify(panelPresentation),orderChanged=JSON.stringify(order)!==JSON.stringify(tvOrder);
    var pos=String(data.tvGroupPosition||'end');if(!/^(start|end|before-netflix|after-netflix|before-youtube|after-youtube|[1-9][0-9]{0,4})$/.test(pos))pos='end';
    var positionChanged=pos!==tvGroupPosition;tvGroupPosition=pos;
    snapshotRequest=typeof data.tvChannelRequest==='string'&&/^[a-f0-9]{32}$/.test(data.tvChannelRequest)?data.tvChannelRequest:'';
    panelPresentation=next;tvOrder=order;
    var selected=Array.isArray(data.clownGroups)?data.clownGroups.filter(function(n){return typeof n==='string'&&n.length<=120;}).slice(0,500):null;
    var clownChanged=!clownConfigKnown||JSON.stringify(selected)!==JSON.stringify(clownSelection);clownSelection=selected;clownConfigKnown=true;
    clownRequest=typeof data.clownGroupRequest==='string'&&/^[a-f0-9]{32}$/.test(data.clownGroupRequest)?data.clownGroupRequest:'';
    sendClownGroups();
    if(clownChanged&&open&&clownMode()&&view&&!dialog){if(view.type==='home')display(view);else if(view.type==='list'&&!clownSections().some(function(s){return s.index===view.section.index;})){trail=[];display(make('home'));}}

    if(orderChanged){tvRanks=Object.create(null);order.forEach(function(n,i){var k=fold(n.trim());if(tvRanks[k]===undefined)tvRanks[k]=i;});if(open&&tvMode()&&view&&view.type==='tv'&&!dialog)drawTVList(view);}
    if(changed||positionChanged)w.dispatchEvent(new Event('saka-plugin-selection'));
    maybeSendSnapshot(tvHome);
  }).catch(function(){}).then(function(){w.clearTimeout(timer);panelFetch=false;});
}
var lastPhonePortrait=phoneDock();
function tvMode(){return !!plugin&&plugin.id===TV_ID;}
function tvPlugins(){return plugins.filter(function(p){return p.id===TV_SOURCE_ID;});}
function netflixMerged(){return !w.SakaLegacyNetflixEnabled&&plugins.some(function(p){return p.id===TV_SOURCE_ID;})&&plugins.some(function(p){return p.id===NETFLIX_ALT_ID;});}
function mergedNetflixSearch(v){return !!v&&v.type==='search'&&!!v.query&&!!plugin&&plugin.id===TV_SOURCE_ID&&netflixMerged();}
function groupPlugins(){var list=netflixMerged()?plugins.filter(function(p){return p.id!==NETFLIX_ALT_ID;}):plugins;return tvPlugins().length?list.concat([tvGroup]):list;}
function enabledGroup(id){return groupPlugins().some(function(p){return p.id===id;});}
var density = setting('density', 'normal'), playMode = setting('play', 'direct');
var nativeWait = 100000;
var labels = {home:'Anasayfa', movie:'Filmler', series:'Diziler', live:'TV', explore:'Keşfet', search:'Ara'};
var symbols = {home:'⌂', movie:'▤', series:'▥', live:'▣', explore:'◇', search:'⌕'};

function setting(key, fallback) {
  try { return w.localStorage.getItem('saka.catalog.' + key) || fallback; } catch (ignore) { return fallback; }
}
function saveSetting(key, value) {
  try { w.localStorage.setItem('saka.catalog.' + key, value); } catch (ignore) {}
}
function el(tag, cls, text) {
  var node = d.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function add(parent, tag, cls, text) { var node = el(tag, cls, text); parent.appendChild(node); return node; }
function button(parent, key, title, action, cls) {
  var b = add(parent, 'button', cls || 'rk-chip', title);
  b.type = 'button'; b.setAttribute('data-rk-key',key);
  b.addEventListener('click', function (e) { e.preventDefault(); action(); });
  return b;
}
function line(node, mode) { node.setAttribute('data-rk-line', mode || 'flat'); return node; }
function pressed(node, on) { node.setAttribute('aria-pressed', on ? 'true' : 'false'); }
function each(nodes, fn) { Array.prototype.forEach.call(nodes, fn); }
function valid(ticket) { return ticket === null || (open && version === ticket); }
function cancelViewWork() { w.clearTimeout(searchTimer);searchTimer=0;version++; queue = queue.filter(function (job) { return valid(job.ticket); }); }

// The native bridge accepts a single request at a time, including the panel refresh.
function request(path, args, ticket, callback, urgent) {
  var job = {path:path, args:args, ticket:ticket, done:callback, tries:0};
  if (urgent) queue.unshift(job); else queue.push(job);
  pump();
}
function pump() {
  if (inFlight) return;
  var job;
  while (queue.length) { job = queue.shift(); if (valid(job.ticket)) break; job = null; }
  if (!job) return;
  inFlight = job; job.id = String(++serial);
  var id = job.id;
  job.timer = w.setTimeout(function () { finish(id, {error:'Motor zamanında yanıt vermedi.'}); }, nativeWait);
  try {
    if (!nativeKey || !w.SakaEmbeddedNative) throw new Error('Gömülü motor bağlantısı yok.');
    w.SakaEmbeddedNative.request(nativeKey, id, job.path, JSON.stringify(job.args));
  } catch (e) { finish(id, {error:e.message}); }
}
function finish(id, result) {
  var job = inFlight;
  if (!job || job.id !== String(id) || job.retrying) return;
  w.clearTimeout(job.timer);
  if (valid(job.ticket) && /Motor meşgul/i.test(result.error || '') && job.tries++ < 4) {
    job.retrying = true;
    w.setTimeout(function () {
      if (inFlight !== job) return;
      inFlight = null;
      job.retrying = false;
      if (valid(job.ticket)) queue.unshift(job);
      pump();
    }, 180 * job.tries);
    return;
  }
  inFlight = null;
  try { if (valid(job.ticket)) job.done(result); } finally { pump(); }
}
function refresh() {
  if (open || panelPending || !nativeKey || !w.SakaEmbeddedNative) return;
  panelPending = true;loadPanelPresentation();
  request('/status', {}, null, function (r) {
    panelPending = false;
    if (!Array.isArray(r.plugins)) return;
    var nextPlugins = r.plugins.filter(function (p) { return p && typeof p.id === 'string' && typeof p.name === 'string' && p.id!==TV_ID; });
    if(JSON.stringify(nextPlugins)!==JSON.stringify(plugins)){tvHome=null;if(groupReturn&&groupReturn.id===TV_ID)groupReturn=null;}
    plugins=nextPlugins;
    panelTime = Date.now();
    w.dispatchEvent(new Event('saka-plugin-selection'));
  });
}
function syncRows(list) {
  var old = Object.create(null), keep = Object.create(null);
  each(list.querySelectorAll('li[data-rectv-group]'), function (row) { old[row.dataset.rectvGroup] = row; });
  var groups=groupPlugins(), ordered=[], replacement=null;
  groups.forEach(function (p) {
    var row = old[p.id], special=netflixReplacement(p.id), name=displayName(p);
    if (!row) {
      row = el('li'); row.dataset.rectvGroup = p.id;
    }
    row.id=groupRowId(p.id);
    var title=row.querySelector('.st-group-name');
    var icon=row.querySelector('.saka-film-group-icon'), custom=row.querySelector('.saka-plugin-custom-logo'), url=logoAddress(p.id);
    if(url){
      if(!custom){custom=el('img','saka-plugin-custom-logo');custom.alt='';custom.decoding='async';custom.setAttribute('aria-hidden','true');row.insertBefore(custom,row.firstChild);}
      if(custom.getAttribute('src')!==url){custom.hidden=false;custom.onerror=function(){custom.hidden=true;if(special&&icon)icon.hidden=false;};custom.onload=function(){custom.hidden=false;if(special&&icon)icon.hidden=true;};custom.src=url;}
    }else if(custom)custom.remove();
    if(special){
      if(!icon){icon=el('span','saka-film-group-icon','N');icon.setAttribute('aria-hidden','true');row.insertBefore(icon,row.firstChild);}
      icon.hidden=!!url&&custom&&!custom.hidden;
    }else if(icon)icon.remove();
    if(!title)title=add(row,'span','st-group-name');
    title.classList.toggle('saka-film-group-title',special);
    if(title.textContent!==name)title.textContent=name;
    if(row.getAttribute('aria-label')!==name)row.setAttribute('aria-label',name);
    keep[p.id]=true;
    if(special)replacement=row;else ordered.push(row);
  });
  Object.keys(old).forEach(function (id) { if (!keep[id]) old[id].remove(); });
  if(!w.SakaLegacyNetflixEnabled){
    var youtube=d.getElementById('saka-youtube-group');
    if(youtube&&youtube.parentNode===list)ordered.unshift(youtube);
    if(replacement)ordered.unshift(replacement);
  }
  var tv=ordered.filter(function(row){return row.dataset.rectvGroup===TV_ID;})[0];
  var desired=Array.prototype.filter.call(list.children,function(row){return ordered.indexOf(row)<0;}).concat(ordered.filter(function(row){return row!==tv;}));
  if(tv){
    var index=desired.length,pos=tvGroupPosition;
    if(pos==='start')index=0;
    else if(/^[1-9][0-9]*$/.test(pos))index=Math.min(desired.length,Number(pos)-1);
    else if(/^(before|after)-(netflix|youtube)$/.test(pos)){
      var target=pos.indexOf('netflix')>=0?'saka-film-group':'saka-youtube-group';
      var found=desired.findIndex(function(row){return row.id===target;});
      if(found>=0)index=found+(pos.indexOf('after-')===0?1:0);
    }
    desired.splice(index,0,tv);
  }
  var active=d.activeElement, cursor=list.firstElementChild;
  desired.forEach(function(node){if(node!==cursor)list.insertBefore(node,cursor);else cursor=cursor.nextElementSibling;});
  if(active&&list.contains(active)&&d.activeElement!==active){try{active.focus({preventScroll:true});}catch(e){active.focus();}}
}
function fold(s) {
  return String(s || '').toLowerCase().replace(/i\u0307/g,'i').replace(/[ıİ]/g,'i')
    .replace(/ş/g,'s').replace(/ç/g,'c').replace(/ğ/g,'g').replace(/ö/g,'o').replace(/ü/g,'u');
}
function groupOf(s) {
  var name = fold(s.name);
  if (/canli|\blive\b|kanal/.test(name)) return 'live';
  if (/dizi|series|sezon|episode|drama series/.test(name)) return 'series';
  if (/film|movie|sinema/.test(name)) return 'movie';
  if (/spor|sport|\btv\b/.test(name)) return 'live';
  return 'other';
}
function choices(tab) {
  var list = sections.filter(function (s) { return groupOf(s) === tab; });
  if (list.length && tab === 'movie' && plugin.id === 'RecTVBC') {
    list = list.concat(sections.filter(function (s) { return groupOf(s) === 'other'; }));
  }
  return list;
}
var cncLiveOnly=["ClownIPTVProvider","CricifyProvider","DaddyLiveProvider","EasyPlayProvider","JioTVPlusProvider","LivXowProvider","M3UPlaylistPlayerProvider","NTVProvider","PlayFyProvider","PlayZTVProvider","PPVProvider","RadioIndiaProvider","SKTechProvider","SportzxProvider","TamilUltraProvider"];
function daddyLive(){return !!plugin&&cncLiveOnly.indexOf(plugin.id)>=0;}
function visibleCatalogItem(item,section){return daddyLive() ? isLive(item,section) : !isLive(item,section);}
function homeSections() {
  if(daddyLive())return sections.slice();
  var best = [], rest = sections.filter(function(s){return groupOf(s)!=='live';});
  ['movie','series'].forEach(function (kind) {
    var hit = rest.filter(function (s) { return groupOf(s) === kind; })[0];
    if (hit) { best.push(hit); rest.splice(rest.indexOf(hit), 1); }
  });
  return best.concat(rest).slice(0,6);
}
function isLive(item, section) {
  if(daddyLive())return true;
  var kind=fold(item.kind).replace(/[\s_-]/g,'');
  return /^(live|livestream|livestreaming|livestreamloadresponse|livesearchresponse|livetv|iptv|tv|tvchannel|channel|sport|sports|canli|canlitv|canliyayin)$/.test(kind) ||
    (!!section && groupOf(section) === 'live' && !/^(movie|film|tvseries|series|anime|cartoon|dorama|documentary|asian drama|ova)/.test(kind));
}
function eligible(item) { return item && item.id && String(item.kind || '').toUpperCase() !== 'NSFW'; }
function groupsLoaded() { return view && view.type !== 'boot' && (tvMode() || !!provider); }
function make(type, tab) { return {type:type, tab:tab || type, key:'', y:0, strips:{}, results:[], lastPage:0, more:false}; }

function mount() {
  if (root) return;
  root = el('section'); root.id = 'saka-rectv-overlay'; root.hidden = true;
  root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','İçerik kataloğu');
  var head = add(root,'div','rk-header'), brand = add(head,'div','rk-brand'); headSearch = add(head,'div','rk-head-search');
  var mark = add(brand,'span','rk-monogram','S'); mark.setAttribute('aria-hidden','true');
  var text = add(brand,'div','rk-wordmark'); add(text,'strong','','SAKATV'); wordmark = add(text,'small');
  nav = line(add(head,'nav','rk-nav'),'tabs'); nav.setAttribute('aria-label','Katalog menüsü'); nav.setAttribute('data-rk-strip','tabs');
  tools = line(add(head,'div','rk-tools'),'tools');
  scroller = add(root,'div','rk-scroll'); sheet = add(root,'div','rk-sheet'); sheet.hidden = true;
  (d.getElementById('nav') || d.body).appendChild(root);
  if (typeof w.IntersectionObserver === 'function') {
    artwork = new w.IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { if (entry.isIntersecting || entry.intersectionRatio > 0) loadImage(entry.target); });
    }, {root:scroller, rootMargin:'280px 180px'});
  }
  scroller.addEventListener('scroll',function(){scheduleLayout();if(open&&view&&view.type==='tv'&&!view.scanning&&!view.tasks.length&&view.nextTasks.length&&scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<140){view.tasks=view.nextTasks;view.nextTasks=[];tvScan(view);}},{passive:true});
  root.addEventListener('scroll',function () { if (!artwork) scheduleLayout(); },true);
  root.addEventListener('focusin',function (e) {
    if (open && view && !dialog && e.target.hasAttribute('data-rk-key')) view.key = e.target.getAttribute('data-rk-key');
  });
  root.addEventListener('pointerdown',function () { restoreCard=false; pendingFocusKey=""; },true);
  root.addEventListener('touchstart',function (e) {
    restoreCard=false; pendingFocusKey="";
    swipe = e.touches.length === 1 && canShowGroups() && !e.target.closest('input') ? e.touches[0] : null;
  },{passive:true});
  root.addEventListener('touchcancel',function () { swipe = null; });
  root.addEventListener('touchend',function (e) {
    var from = swipe, to = e.changedTouches[0]; swipe = null;
    if (!from || !to || from.identifier !== to.identifier) return;
    var dx = to.clientX-from.clientX, dy = to.clientY-from.clientY;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)*1.5 && canShowGroups()) {
      if (e.cancelable) e.preventDefault();
      suppressClickUntil = Date.now()+350;
      if(dx>0)showGroups();else returnToPlaying();
    }
  });
  root.addEventListener('click',function (e) {
    if (e.detail && Date.now() < suppressClickUntil) eat(e);
  },true);
  ['touchstart','touchmove','touchend','click'].forEach(function (type) {
    root.addEventListener(type,function (e) { e.stopPropagation(); },type === 'click' ? false : {passive:true});
  });
}
function loadImage(image) {
  var url = image.getAttribute('data-rk-src');
  if (!url) return;
  if (artwork) artwork.unobserve(image);
  image.removeAttribute('data-rk-src');
  image.onerror = function () { image.hidden = true; };
  image.alt = ''; image.setAttribute('decoding','async'); image.src = url;
}
function artworkFor(frame, item) {
  var title = String(item.title || item.name || 'İçerik');
  var letter = add(frame,'span','rk-letter',title.trim().slice(0,1).toUpperCase());
  letter.setAttribute('aria-hidden','true');
  if (!/^https?:\/\//i.test(item.poster || '')) return;
  var image = add(frame,'img'); image.alt = ''; image.setAttribute('decoding','async'); image.setAttribute('data-rk-src',item.poster);
  if (artwork) artwork.observe(image);
}
function columns() {
  homeTV = w.sakaTvTvMode===true || w.bIsAndroidTv===true || w.bIsAndroidTv==='true' || !!(w.SakaRemoteInput&&w.SakaRemoteInput.isTv());
  root.classList.toggle('rk-tv',homeTV);
  var width=w.innerWidth, portrait=w.matchMedia('(orientation: portrait)').matches;
  var n=homeTV?5:portrait?(width<600?2:width<900?3:4):(width<600?2:width<900?3:width<1200?4:5);
  root.style.setProperty('--sf-cols',String(n));return n;
}
function card(parent, key, item, section, origin) {
  var live = isLive(item,section), title = String(item.title || item.name || 'İçerik');
  var series = /series|anime|episode|dorama|cartoon/i.test(item.kind||'') || section && groupOf(section)==='series';
  var b = button(parent,key,'',function () { view.key = key; openItem(item, section, origin); },'rk-card sf-card');
  b.setAttribute('aria-label',title); b.title = title;
  var frame = add(b,'span','sf-art');
  add(frame,'span','sf-fallback',live?'TV':series?'DİZİ':'FİLM');
  if (/^https?:\/\//i.test(item.poster || '')) {
    var image=add(frame,'img');image.alt='';image.setAttribute('decoding','async');image.setAttribute('data-rk-src',item.poster);if(artwork)artwork.observe(image);
  }
  add(b,'span','sf-title',title); add(b,'span','sf-sub',live?'Canlı TV':series?'Dizi':'Film');
  return b;
}
function resultRow(parent,key,item,section,origin,index,action){
  var live=isLive(item,section),title=String(item.title||item.name||'İçerik');
  var series=/series|anime|episode|dorama|cartoon/i.test(item.kind||'')||section&&groupOf(section)==='series';
  var lineNode=line(add(parent,'div','rk-result-line'));
  var row=button(lineNode,key,'',function(){view.key=key;if(action)action();else openItem(item,section,origin);},'rk-result-row');
  row.setAttribute('aria-label',title);add(row,'span','list-ch',String(index+1));
  var logo=add(row,'span','nav_logo');add(logo,'span','sf-fallback',live?'TV':series?'DİZİ':'FİLM');
  if(/^https?:\/\//i.test(item.poster||'')){var image=add(logo,'img');image.alt='';image.setAttribute('data-rk-src',item.poster);if(artwork)artwork.observe(image);}
  var copy=add(row,'span','st-channel-copy');add(copy,'span','list-title',title);add(copy,'small','st-channel-sub',live?'Canlı TV':series?'Dizi':'Film');return row;
}
function message(parent, text) {
  var box = add(parent,'div','rk-msg',text); box.setAttribute('role','status'); return box;
}
function keyed(key, area) {
  var found = null;
  if (key) each((area || root).querySelectorAll('[data-rk-key]'),function (node) {
    if (node.getAttribute('data-rk-key') === key) found = node;
  });
  return found;
}
function within(node, parent, horizontal) {
  var nr = node.getBoundingClientRect(), pr = parent.getBoundingClientRect(), pad = 3;
  if (horizontal) {
    var sx=pr.width/parent.offsetWidth||1;
    if (nr.left < pr.left + pad) parent.scrollLeft += (nr.left - pr.left - pad)/sx;
    else if (nr.right > pr.right - pad) parent.scrollLeft += (nr.right - pr.right + pad)/sx;
  } else {
    var sy=pr.height/parent.offsetHeight||1;
    if (nr.top < pr.top + pad) parent.scrollTop += (nr.top - pr.top - pad)/sy;
    else if (nr.bottom > pr.bottom - pad) parent.scrollTop += (nr.bottom - pr.bottom + pad)/sy;
  }
}
function reveal(node) {
  var strip = node.closest('[data-rk-strip]');
  if (strip) within(node,strip,true);
  if (scroller.contains(node)) within(node,scroller,false);
}
function focus(node) {
  if (!node || !d.documentElement.contains(node)) return;
  try { node.focus({preventScroll:true}); } catch (ignore) { node.focus(); }
  reveal(node);
}
function snap() {
  if (!view || !open || zapPending || root.hidden) return;
  if (choicePanel) { view.y = choicePanel.host.scrollTop; return; }
  view.y = scroller.scrollTop; view.strips = {};
  each(root.querySelectorAll('[data-rk-strip]'),function (s) { view.strips[s.getAttribute('data-rk-strip')] = s.scrollLeft; });
}
function position() {
  each(root.querySelectorAll('[data-rk-strip]'),function (node) {
    var x = view.strips[node.getAttribute('data-rk-strip')]; if (x) node.scrollLeft = x;
  });
  scroller.scrollTop = view.y;
  if(view.type==='home' && view.y===0){focus(keyed('query'));scroller.scrollTop=0;restoreCard=false;pendingFocusKey="";return;}
  var wanted = view.key, dest = keyed(wanted);
  var first = dest || scroller.querySelector('.rk-card, .rk-result-row, input') || keyed('query') || scroller.querySelector('button');
  if (first) focus(first);
  if (!dest && wanted) { view.key = wanted; pendingFocusKey=wanted; } else pendingFocusKey="";
}
function applyFocus(wanted, preferred) {
  if (dialog) return;
  var match = keyed(wanted);
  if (match) { focus(match); return; }
  if (preferred && restoreCard) { restoreCard = false; focus(preferred); }
}
function showHeader() {
  wordmark.textContent = displayName(plugin);
  nav.textContent = ''; tools.textContent = ''; headSearch.textContent='';
  if (groupsLoaded()) {
    var v=view, form=line(add(headSearch,'form','rk-search')), input=add(form,'input');
    input.type='search';input.maxLength=120;input.autocomplete='off';input.value=v.draft||v.query||'';
    input.placeholder=clownMode()?(view.type==='home'?'Grup ara':'Yüklenen kanallarda ara'):plugin.id==='CricifyProvider'?'Maç ara':(tvMode()||daddyLive())?'Kanal ara':'Film veya dizi ara';input.setAttribute('aria-label',input.placeholder);input.setAttribute('data-rk-key','query');input.setAttribute('enterkeyhint','search');
    function search(submit){
      if(!open||!root.contains(input))return;
      var q=input.value.trim();w.clearTimeout(searchTimer);searchTimer=0;
      if(submit)input.blur();
      if(tvMode()){view.query=q;view.draft=input.value;view.key='query';drawTVList(view);if(submit)focus(scroller.querySelector('.rk-result-row')||input);return;}
      if(clownMode()){view.draft=input.value;clownFilter();if(submit)focus(scroller.querySelector('[data-clown-filter]:not([hidden]) button')||input);return;}

      if(!q){if(view.type==='search')updateSearchView(input,'');return;}
      if(!submit&&q.length<2)return;
      if(view.type==='search'&&view.query===q){if(submit)focus(scroller.querySelector('.rk-result-row')||input);return;}
      updateSearchView(input,q);
    }
    function edited(){if(!open)return;view.draft=input.value;restoreCard=false;pendingFocusKey='';w.clearTimeout(searchTimer);searchTimer=0;
      var q=input.value.trim();
      // Immediately invalidate in-flight results from older queries, but preserve the keyboard DOM.
      if(view.type==='search'&&view.query!==q){cancelViewWork();view.query='';view.results=[];view.lastPage=0;view.more=false;scroller.textContent='';rows=null;rowLookup=null;}
      if(tvMode()||clownMode()||!q){search(false);return;}
      if(q.length>=2)searchTimer=w.setTimeout(function(){search(false);},330);
    }
    input.addEventListener('input',function(e){if(!e.isComposing)edited();});input.addEventListener('compositionend',edited);
    input.addEventListener('sakainputend',function(e){e.preventDefault();if(e.detail==='submit')search(true);else {input.blur();focus(keyed('submit'));}});
    form.addEventListener('submit',function(e){e.preventDefault();search(true);});button(form,'submit','Ara',function(){search(true);});

  }
  nav.hidden=true; tools.hidden=true;
}
// Keep the existing search input attached: rebuilding it closes Saka's custom keyboard.
function updateSearchView(input,q){
  cancelViewWork();closeSheet();restoreCard=false;pendingFocusKey='';rows=null;rowLookup=null;
  if(artwork)artwork.disconnect();
  if(q){if(view.type!=='search'){snap();trail.push(view);}view=make('search');view.query=q;view.draft=input.value;view.key='query';}
  else{view=trail.filter(function(v){return v.type==='home';})[0]||make('home');trail=[];view.draft='';view.y=0;view.key='';}
  d.body.classList.toggle('saka-rk-home',view.type==='home');d.body.classList.add('saka-rk-browse');
  scroller.textContent='';scroller.classList.remove('sf-home');scroller.scrollTop=0;
  if(q)renderSearch();else renderHome();scheduleLayout();
}
function scheduleLayout() {
  if (!open || layoutFrame) return;
  layoutFrame = (w.requestAnimationFrame || function (fn) { return w.setTimeout(fn,16); })(function () {
    layoutFrame = 0; if (!open || dialog) return;
    var box = scroller.getBoundingClientRect();
    if (!artwork) each(scroller.querySelectorAll('img[data-rk-src]'),function (img) {
      var b = img.getBoundingClientRect();
      if (b.bottom >= box.top - 140 && b.top <= box.bottom + 160 && b.left <= box.right + 100 && b.right >= box.left - 100) loadImage(img);
    });
    if (view.type === 'home') each(scroller.querySelectorAll('.rk-block'),function (shelf) {
      if (!shelf.rkFetch) return;
      var rect = shelf.getBoundingClientRect();
      if (rect.top <= box.bottom + 140 && rect.bottom >= box.top - 140) shelf.rkFetch();
    });
  });
}
function configureRemote() { if (w.SakaRemoteInput) w.SakaRemoteInput.sync(); }
function enterLayer() {
  mount(); open = true; root.hidden = false; root.setAttribute('data-density',density); if(w.sakaShowRekTVList)w.sakaShowRekTVList(); columns();
  d.body.classList.add('saka-catalog-open'); configureRemote();
}
function leaveLayer(playing) {
  if (!open) return;
  snap(); zapPending=null;autoLiveDock=false; if(view&&view.type==='home'){view.y=0;view.key='';} if(plugin&&view&&view.type!=='boot'){browseMemory={id:plugin.id,view:view,trail:trail.slice()};} open = false; cancelViewWork(); closeSheet(); restoreCard = false;
  removeChoicePanel(); playerList = null;
  if (artwork) artwork.disconnect();
  root.hidden = true; scroller.textContent = ''; nav.textContent = ''; tools.textContent = ''; rows = null;
  d.body.classList.remove('saka-catalog-open','saka-rk-home','saka-rk-browse'); configureRemote();
  if (!playing) {
    if (w.bNavOpened && w.hideNav) w.hideNav();
    var row = plugin && d.getElementById(groupRowId(plugin.id));
    if (row && w.bNavOpened && w.bGroupsOpened) {
      row.tabIndex = -1; w.oSelectedItem = row;
      try { row.focus({preventScroll:true}); } catch (ignore) { row.focus(); }
    }
    if (!sameStream()) { returnStream = null; }
  }
}
function display(next) {
  autoLiveDock=false;cancelViewWork(); closeSheet(); if(next.type==='home'){next.y=0;next.key='';next.draft='';} view = next; rows = null; pendingFocusKey=""; d.body.classList.toggle('saka-rk-home',next.type==='home');d.body.classList.toggle('saka-rk-browse',!choiceView(next));columns();
  if (artwork) artwork.disconnect();
  scroller.textContent = ''; scroller.scrollTop = 0;scroller.classList.remove('sf-home');
  if (choiceView(next)) {
    restoreCard = false;
    if (!choicePanel || !w.bNavOpened || w.bGroupsOpened) w.sakaShowRekTVList();
    renderChoices(next,true); return;
  }
  removeChoicePanel(); root.hidden = false;
  restoreCard = !next.key && (next.type === 'tv' || next.type === 'list' || next.type==='search'&&!!next.query);
  showHeader();
  switch (next.type) {
    case 'boot': boot(); break;
    case 'home': renderHome(); break;
    case 'tv': renderTV(); break;
    case 'list': renderList(); break;
    case 'explore': renderExplore(); break;
    case 'search': renderSearch(); break;
    case 'settings': renderSettings(); break;
  }
  position(); scheduleLayout();
}
function push(next) { if(zapPending)revealZap(); snap(); trail.push(view); display(next); }
function back() {
  if (dialog) {
    var key = dialog.backKey;
    cancelViewWork(); closeSheet(); if (key) view.key = key; display(view); return;
  }
  if (choiceView(view) && view.type==='sources' && trail.length && (!sameStream()||view.live&&isLiveList(trail[trail.length-1]))) { display(trail.pop()); return; }
  closeChoicesToPlayer();
}
function openTab(tab) {
  if (view.type === tab || view.type === 'list' && view.tab === tab && view.fromTab) return;
  if (tab === 'search') { push(make('search')); return; }
  snap();
  var home = view.type === 'home' ? view : trail.filter(function (v) { return v.type === 'home'; })[0] || make('home');
  if (tab === 'home') { trail = []; display(home); return; }
  trail = [home];
  if (tab === 'explore') display(make('explore'));
  else { var next = listView(choices(tab)[0],tab); next.fromTab = true; display(next); }
}
function listView(section, tab) {
  var next = make('list',tab); next.section = section; return next;
}
function openSection(section) {
  var kind = groupOf(section), tab = kind === 'other' ? 'explore' : kind;
  push(listView(section,tab));
}
function clearData() { pages = []; sections = []; trail = []; returnStream = null; }
function begin(id) {
  if (open || entering) return;
  if(Date.now()-presentationTime>=60000)loadPanelPresentation();
  var selected = groupPlugins().filter(function (p) { return p.id === id; })[0];
  if (!selected) return;
  groupReturn=null; exitToGroups = false; reopenPlugin=true;
  if(id===TV_ID){if(!tvMode()){browseMemory=null;clearData();plugin=tvGroup;provider='';providers=[];if(tvHome&&Date.now()-tvHome.created>180000)tvHome=null;}trail=[];enterLayer();display(tvHome||newTV());return;}
  if (plugin && plugin.id === id && provider && sections.length) { trail=[];enterLayer();display(make('home'));if(clownMode()){loadPanelPresentation();sendClownGroups();}return; }
  browseMemory=null;
  removeChoicePanel();
  plugin = selected; providers = []; provider = ''; clearData();
  entering = true; enterLayer(); display(make('boot')); entering = false;
}
function boot() {
  var ticket = version, box = message(scroller, 'Katalog açılıyor…');
  function error(text) {
    box.textContent = text;
    var row = line(add(scroller,'div','rk-options'));
    focus(button(row,'retry','Yeniden dene',function () { display(make('boot')); })); rows = null;
  }
  function loadSections() {
    request('/sections',{provider:provider},ticket,function (r) {
      if (r.error) { error(r.error); return; }
      sections = (Array.isArray(r.sections)?r.sections:[]).filter(function (s) { return s && s.index != null && (s.name || plugin.id==='CricifyProvider'); }).map(function(s){
        // CloudStream's dynamic home uses the inherited unnamed MainPageData.
        // Keep its native index so getMainPage can return the actual event catalog.
        return plugin.id==='CricifyProvider' && !String(s.name||'').trim() ? {index:s.index,name:'Canlı maçlar',dynamicHome:true} : s;
      });
      display(make('home'));if(clownMode()){loadPanelPresentation();sendClownGroups();}
    },true);
  }
  request('/status',{plugin:plugin.id},ticket,function (r) {
    if (r.error) { error(r.error); return; }
    providers = (Array.isArray(r.providers)?r.providers:[]).filter(function (p) { return typeof p === 'string' && p.length; });
    if (!providers.length) { error('Bu eklentide katalog sağlayıcısı bulunamadı.'); return; }
    var saved = setting('provider.'+plugin.id,'');
    provider = providers.indexOf(saved) >= 0 ? saved : providers[0];providerHints[plugin.id]=providers.slice();saveSetting('provider.'+plugin.id,provider);loadSections();
  },true);
}
function cacheTag(path,args) { return path + '|' + JSON.stringify(args); }
function catalogPage(path,args,ticket,callback,front,force) {
  var key = cacheTag(path,args), old = -1;
  for (var i=0;i<pages.length;i++) if (pages[i].key === key) { old = i; break; }
  if (old >= 0) {
    var entry = pages.splice(old,1)[0];
    if (!force && Date.now()-entry.time<120000) { pages.push(entry); callback(entry.value); return; }
  }
  request(path,args,ticket,function (r) {
    if (!r.error) {
      r = {items:(Array.isArray(r.items)?r.items:[]).filter(eligible), more:!!r.more};
      pages.push({key:key,value:r,time:Date.now()}); if (pages.length > 12) pages.shift();
    }
    callback(r);
  },front);
}
function catalogOrigin(section,page) { return {path:'/catalog',args:{provider:provider,section:section.index,page:page}}; }
function retry(parent, key, text, action) {
  message(parent,text); var row = line(add(parent,'div','rk-options'));
  return button(row,key,'Yeniden dene',action);
}
function readRecent(){try{var a=JSON.parse(setting('recent.'+plugin.id+'.'+provider,'[]'));return Array.isArray(a)?a.filter(function(x){return x&&eligible(x.item);}).slice(0,5):[];}catch(e){return [];}}
function rememberRecent(item,section,origin){if(!item||!item.id)return;var a=readRecent().filter(function(x){return x.item&&x.item.title!==item.title;});a.unshift({item:{id:item.id,title:item.title,kind:item.kind,poster:item.poster},section:section||null,origin:origin||null});saveSetting('recent.'+plugin.id+'.'+provider,JSON.stringify(a.slice(0,5)));}
function titleIdentity(item){return JSON.stringify([plugin.id,provider,fold(item.kind),fold(item.title)]);}
function episodeIdentity(item,ep,live,entries){
  var info=episodeInfo(ep,0); return JSON.stringify([titleIdentity(item),live?'live':entries&&entries.length===1&&/movie/i.test(item.kind||'')?'film':info.episode!==null?[info.season||0,info.episode]:fold(ep.title||item.title)]);
}
function readEpisodeHistory(){try{var a=JSON.parse(setting('episodeHistory','[]'));return Array.isArray(a)?a.filter(function(x){return x&&typeof x.title==='string'&&typeof x.episode==='string';}).slice(0,150):[];}catch(e){return [];}}
function lastEpisode(item,entries){var key=titleIdentity(item),h=readEpisodeHistory().filter(function(x){return x.title===key;})[0];if(!h)return -1;return entries.findIndex(function(ep){return episodeIdentity(item,ep,false,entries)===h.episode;});}
function rememberEpisode(item,ep,entries){var key=titleIdentity(item),a=readEpisodeHistory().filter(function(x){return x.title!==key;});a.unshift({title:key,episode:episodeIdentity(item,ep,false,entries)});saveSetting('episodeHistory',JSON.stringify(a.slice(0,150)));}
function renderHome() {
  if(clownMode()){
    add(scroller,'h2','rk-heading','Kanal grupları');
    if(!clownConfigKnown){message(scroller,'Grup ayarları sunucudan alınıyor…');var loadingRow=line(add(scroller,'div','rk-options'));button(loadingRow,'clown-retry','Yeniden dene',loadPanelPresentation,'rk-option');return;}
    var groups=clownSections();
    if(!groups.length){message(scroller,'Gösterilecek grup yok. Yönetim panelindeki ClownIPTV grup seçimini kontrol edin.');return;}
    var list=add(scroller,'div','rk-results-list'),frag=d.createDocumentFragment();
    groups.forEach(function(s,i){var b=resultRow(frag,'clown-group-'+s.index,{id:String(s.index),title:s.name,kind:'Live'},s,null,i,function(){openSection(s);});b.parentNode.setAttribute('data-clown-filter',s.name);});
    list.appendChild(frag);clownFilter();return;
  }
  var v = view, ticket = version, shelves = homeSections();scroller.classList.add('sf-home');
  if(plugin.id==='CricifyProvider' && shelves.length===1 && shelves[0].dynamicHome){
    v.section=shelves[0];add(scroller,'h2','rk-heading',v.section.name);renderResults();return;
  }
  var recent=readRecent().filter(function(x){return visibleCatalogItem(x.item,x.section);});if(recent.length){var h=add(scroller,'section','rk-block');add(h,'h2','sf-heading','Son izlenenler');var g=line(add(h,'div','sf-grid rk-home-grid'),'grid');recent.forEach(function(x,i){card(g,'recent-'+i,x.item,x.section,x.origin);});}
  if (!shelves.length) { message(scroller,'Bu sağlayıcıda kategori yok. İçerik adına göre arama yapabilirsin.'); return; }
  shelves.forEach(function (section, idx) {
    var box = add(scroller,'section','rk-block'), heading = line(add(box,'div','rk-shelfhead'));
    add(heading,'h2','sf-heading',groupOf(section)==='movie'?'Önerilen filmler':groupOf(section)==='series'?'Önerilen diziler':section.name);
    button(heading,'more-'+idx,'Tümünü gör ›',function () { openSection(section); },'rk-more');
    var slots = add(box,'div','rk-slots'), origin = catalogOrigin(section,1);
    function load() {
      box.rkFetch = null;
      catalogPage(origin.path,origin.args,ticket,function (r) {
        var focusKey = v.key;
        slots.textContent = '';
        if (r.error) {
          retry(slots,'retry-'+idx,r.error,load);
        } else if (!r.items.some(function(item){return visibleCatalogItem(item,section);})) message(slots,daddyLive()?'Kanal bulunamadı.':'Bu kategoride film veya dizi bulunamadı.');
        else {
          var rail = daddyLive()?add(slots,'div','rk-results-list'):line(add(slots,'div','sf-grid rk-home-grid'),'grid');
          var frag=d.createDocumentFragment();
          r.items.filter(function(item){return visibleCatalogItem(item,section);}).slice(0,daddyLive()?300:60).forEach(function (item, i) { if(daddyLive())resultRow(frag,'shelf-'+idx+'-'+i,item,section,origin,i);else card(frag,'shelf-'+idx+'-'+i,item,section,origin); });
          rail.appendChild(frag);
        }
        rows = null;
        if (valid(ticket) && !dialog) {
          var match = keyed(focusKey,slots);
          if (match && (pendingFocusKey===focusKey||!root.contains(d.activeElement)||d.activeElement===match)) {pendingFocusKey="";focus(match);}
          else if (restoreCard && slots.querySelector('.rk-card')) { restoreCard = false; focus(slots.querySelector('.rk-card')); }
        }
        scheduleLayout();
      });
    }
    message(slots,'İçerikler yükleniyor…'); box.rkFetch = load;
    if(idx===0)load();
  });
}

// Live channels from the enabled RekTV plugin only. Keep native item IDs scoped
// to their provider, and resolve a fresh ID when a channel is selected.
function newTV(){
  var v=make('tv');v.channels=[];v.seen=Object.create(null);v.tasks=tvPlugins().map(function(p){return {type:'plugin',plugin:p};});
  v.nextTasks=[];v.errors=[];v.pageFingerprints=Object.create(null);v.created=Date.now();v.scanning=false;v.scanTicket=-1;v.query='';v.context=null;tvHome=v;return v;
}
function tvRequest(task,ticket,done,context){
  if(!task||!task.plugin||task.plugin.id!==TV_SOURCE_ID||!tvPlugins().length){done({error:'RekTV eklentisi etkin değil.'});return;}
  // Native engine holds a single active plugin and provider. Reuse it only
  // within the current scan; a user selection always resolves fresh IDs.
  function selectProvider(){
    function sectionsReady(result){
      if(result.error||task.type==='provider'){done(result);return;}
      var list=Array.isArray(result.sections)?result.sections:[];
      var found=list.filter(function(sec){return sec.name===task.section.name;})[0];
      if(!found){done({error:'Kanal kategorisi bulunamadı.'});return;}
      var origin={path:'/catalog',args:{provider:task.provider,section:found.index,page:task.page}};
      request(origin.path,origin.args,ticket,function(page){done(page,found,origin);},true);
    }
    if(context&&context.provider===task.provider&&context.sections){sectionsReady(context.sections);return;}
    request('/sections',{provider:task.provider},ticket,function(result){
      if(context&&!result.error){context.provider=task.provider;context.sections=result;context.page=null;}
      sectionsReady(result);
    },true);
  }
  if(context&&context.plugin===task.plugin.id&&task.type!=='plugin'){selectProvider();return;}
  request('/status',{plugin:task.plugin.id},ticket,function(r){
    if(r.error){done(r);return;}
    if(context){context.plugin=task.plugin.id;context.provider=null;context.sections=null;context.page=null;}
    if(task.type==='plugin'){done(r);return;}
    selectProvider();
  },true);
}
function tvChannelKey(task,item,ordinal){return JSON.stringify([task.plugin.id,task.provider,task.section.name,item.title||item.name,item.kind,ordinal]);}
function tvAdd(v,task,r,sec,origin){
  var counts=Object.create(null),items=Array.isArray(r.items)?r.items:[];
  var sectionKey=JSON.stringify([task.plugin.id,task.provider,sec.name]);var fingerprint=JSON.stringify(items.map(function(x){return [x.title||x.name,x.kind,x.poster];}));
  var fingerprints=v.pageFingerprints[sectionKey]||(v.pageFingerprints[sectionKey]=Object.create(null));if(fingerprints[fingerprint])return;fingerprints[fingerprint]=true;
  var expand=[];
  items.forEach(function(item){
    if(!eligible(item)||!isLive(item,sec))return;
    var name=JSON.stringify([item.title||item.name,item.kind]);var ordinal=counts[name]||0;counts[name]=ordinal+1;
    var key=tvChannelKey(task,item,ordinal)+'|'+task.page;
    if(v.seen[key])return;v.seen[key]=true;
    expand.push({type:'expand',plugin:task.plugin,provider:task.provider,section:sec,page:task.page,parent:{item:item,section:sec,origin:origin,task:task,ordinal:ordinal,key:key}});
  });
  v.tasks=expand.concat(v.tasks);
  if(r.more&&items.length&&(groupOf(sec)==='live'||items.some(function(item){return item&&isLive(item,sec);})))v.nextTasks.push({type:'page',plugin:task.plugin,provider:task.provider,section:sec,page:task.page+1});
}
function tvParentHit(entry,r,sec){
  var hits=(Array.isArray(r.items)?r.items:[]).filter(function(item){return eligible(item)&&isLive(item,sec)&&item.title===entry.item.title&&item.kind===entry.item.kind;});
  return hits[entry.ordinal];
}
function tvResolveParent(entry,ticket,context,done){
  var tag=JSON.stringify([entry.task.plugin.id,entry.task.provider,entry.task.section.name,entry.task.page]);
  function use(r,sec,origin){
    if(r.error){done(r.error);return;}
    var hit=tvParentHit(entry,r,sec);if(!hit){done('Kanalın güncel kaynağı bulunamadı.');return;}
    done(null,hit,sec,origin);
  }
  if(context&&context.page&&context.page.tag===tag){var p=context.page;use(p.r,p.sec,p.origin);return;}
  tvRequest(entry.task,ticket,function(r,sec,origin){
    if(context&&!r.error)context.page={tag:tag,r:r,sec:sec,origin:origin};use(r,sec,origin);
  },context);
}
function tvStreams(item,ticket,done){
  request('/detail',{id:item.id},ticket,function(r){
    if(r.error){done(r.error);return;}
    var eps=(Array.isArray(r.episodes)?r.episodes:[]).filter(function(ep){return ep&&ep.id;});
    if(!eps.length){done('Oynatılabilir yayın bulunamadı.');return;}
    var found=[],failures=[];
    function next(i){
      if(!valid(ticket))return;
      if(i>=eps.length){done(found.length?null:failures[0]||'Oynatılabilir yayın bulunamadı.',found,failures);return;}
      var ep=eps[i];request('/play',{id:ep.id},ticket,function(result){
        var streams=(Array.isArray(result.streams)?result.streams:[]).filter(function(x){return x&&/^https:\/\//i.test(x.url||'');});
        if(result.error||!streams.length)failures.push(result.error||'Yayın kaynağı boş.');
        streams.forEach(function(stream,j){found.push({ep:ep,epIndex:i,stream:stream,sourceIndex:j,episodeCount:eps.length,sourceCount:streams.length});});
        next(i+1);
      },true);
    }
    next(0);
  },true);
}
function tvSourceLabel(parent,info){
  var base=String(parent.title||parent.name||'Kanal'),name=String(info.stream.name||info.stream.title||'').trim(),epName=String(info.ep.title||'').trim();
  var split=name.indexOf(' - ');if(split>0&&[TV_SOURCE_ID,'RecTV BC','RecTV','RekTV'].some(function(n){return fold(n).replace(/\s+/g,'')===fold(name.slice(0,split)).replace(/\s+/g,'');}))name=name.slice(split+3).trim();
  if(info.episodeCount>1&&epName&&fold(epName)!==fold(base))base=epName;
  if(info.sourceCount>1){
    if(!name||/^(?:kaynak|source|link|server|sunucu)?\s*\d*$/i.test(name)||fold(name)===fold(base))return base+' '+(info.sourceIndex+1);
    return name;
  }
  return base;
}
function tvExpand(v,task,ticket,done){
  var entry=task.parent;
  tvResolveParent(entry,ticket,v.context,function(err,hit,sec,origin){
    if(err){done(err);return;}
    tvStreams(hit,ticket,function(error,found,failures){
      if(error){done(error);return;}
      var counts=Object.create(null);
      found.forEach(function(info){
        var label=tvSourceLabel(hit,info),identity=JSON.stringify([info.ep.title||'',info.stream.name||info.stream.title||'',info.stream.quality||'',info.stream.type||'']);
        var ordinal=counts[identity]||0;counts[identity]=ordinal+1;
        var key=entry.key+'|'+identity+'|'+ordinal;
        if(v.seen[key])return;v.seen[key]=true;
        v.channels.push({item:{id:hit.id,title:label,kind:hit.kind,poster:hit.poster},section:sec,origin:origin,task:entry.task,parent:entry,sourceIdentity:identity,sourceOrdinal:ordinal,key:key,index:v.channels.length});
      });
      done(failures&&failures.length?failures[0]:null);
    });
  });
}
function tvStep(v){
  if(!open||view!==v||dialog||v.scanTicket!==version)return;
  var ticket=version,task=v.tasks[0];
  if(!task&&v.nextTasks.length){v.tasks=v.nextTasks;v.nextTasks=[];task=v.tasks[0];}
  if(!task){v.scanning=false;v.scanComplete=true;drawTVList(v);maybeSendSnapshot(v);return;}
  if(task.type==='expand'){
    tvExpand(v,task,ticket,function(err){
      if(!valid(ticket)||view!==v)return;
      v.tasks.shift();if(err)v.errors.push(task.parent.item.title+': '+err);
      drawTVList(v);tvStep(v);
    });return;
  }
  tvRequest(task,ticket,function(r,sec,origin){
    if(!valid(ticket)||view!==v)return;
    v.tasks.shift();
    if(r.error)v.errors.push(task.plugin.name+': '+r.error);
    else if(task.type==='plugin'){
      var ps=Array.isArray(r.providers)?r.providers:[];if(!ps.length)ps=providerHints[task.plugin.id]||[];if(!ps.length){var saved=setting('provider.'+task.plugin.id,'');if(saved)ps=[saved];}if(!ps.length)v.errors.push(task.plugin.name+': sağlayıcı listesi boş');else providerHints[task.plugin.id]=ps.slice();
      v.tasks=ps.filter(function(name){return typeof name==='string'&&name;}).map(function(name){return {type:'provider',plugin:task.plugin,provider:name};}).concat(v.tasks);
    }else if(task.type==='provider'){
      var ss=Array.isArray(r.sections)?r.sections:[];
      var candidates=ss.filter(function(s){return s&&s.name&&s.index!=null&&(groupOf(s)==='live'||groupOf(s)==='other');});var liveCandidates=candidates.filter(function(s){return groupOf(s)==='live';});if(liveCandidates.length)candidates=liveCandidates;if(!candidates.length)v.errors.push(task.plugin.name+' · '+task.provider+': canlı kategori yok');
      candidates.sort(function(a,b){return (groupOf(b)==='live'?1:0)-(groupOf(a)==='live'?1:0);});
      v.tasks=candidates.map(function(s){return {type:'page',plugin:task.plugin,provider:task.provider,section:s,page:1};}).concat(v.tasks);
    }else {v.context.page={tag:JSON.stringify([task.plugin.id,task.provider,sec.name,task.page]),r:r,sec:sec,origin:origin};tvAdd(v,task,r,sec,origin);}
    drawTVList(v);tvStep(v);
  },v.context);
}
function tvScan(v){
  if(v.scanTicket===version&&v.scanning)return;
  if(!v.tasks.length&&!v.nextTasks.length)return;
  v.scanTicket=version;v.context={};v.scanning=true;drawTVList(v);tvStep(v);
}
function openTVChannel(entry){
  snap();cancelViewWork();var ticket=version;
  showSheet(entry.item.title,'Yayın hazırlanıyor…');
  function failed(text){showSheet(entry.item.title,text,function(){openTVChannel(entry);});}
  tvResolveParent(entry.parent,ticket,null,function(err,hit,sec,origin){
    if(err){failed(err);return;}
    tvStreams(hit,ticket,function(error,found){
      if(error){failed(error);return;}
      var matches=found.filter(function(info){return JSON.stringify([info.ep.title||'',info.stream.name||info.stream.title||'',info.stream.quality||'',info.stream.type||''])===entry.sourceIdentity;});
      var selected=matches[entry.sourceOrdinal];if(!selected){failed('Yayın listesi değişti. TV grubunu yenileyin.');return;}
      provider=entry.task.provider;pages=[];tvHome.selectedEntry=entry;tvHome.key='tv-channel-'+entry.index;
      var ep={id:selected.ep.id,title:entry.item.title};play(selected.stream,entry.item,ep,true);
    });
  });
}
function drawTVList(v){
  if(!open||view!==v||dialog)return;
  var grid=v.tvGrid,tail=v.tvTail;if(!grid||!grid.isConnected)return;
  var q=fold(v.query),wanted=v.key,oldFocus=d.activeElement,keepY=scroller.scrollTop;
  var matches=v.channels.filter(function(c){return !q||fold(c.item.title||c.item.name).indexOf(q)>=0;});
  // Preserve row identities during progressive loading, even with a custom order.
  if(tvOrder.length)matches.sort(function(a,b){var ar=tvRanks[fold(a.item.title||a.item.name)],br=tvRanks[fold(b.item.title||b.item.name)];return (ar===undefined?Infinity:ar)-(br===undefined?Infinity:br)||a.index-b.index;});
  if(v.renderQuery!==q){grid.textContent='';v.tvNodes=Object.create(null);v.rendered=0;v.renderQuery=q;}
  var nodes=v.tvNodes||(v.tvNodes=Object.create(null)),frag=d.createDocumentFragment(),oldRow=oldFocus&&grid.contains(oldFocus)?oldFocus:null;
  for(var i=0;i<matches.length;i++)(function(entry,n){
    if(nodes[entry.index])return;
    var row=resultRow(frag,'tv-channel-'+entry.index,entry.item,entry.section,entry.origin,n,function(){openTVChannel(entry);});
    var detail=row.querySelector('.st-channel-sub');if(detail)detail.textContent=entry.task.plugin.name+' · '+entry.section.name;
    if(v.selectedEntry===entry&&sameStream())row.setAttribute('aria-current','true');
    nodes[entry.index]=row.parentNode;
  })(matches[i],i);
  grid.appendChild(frag);v.rendered=matches.length;
  var cursor=grid.firstElementChild;
  matches.forEach(function(entry,n){var node=nodes[entry.index];if(node!==cursor)grid.insertBefore(node,cursor);else cursor=cursor.nextElementSibling;
    var num=node.querySelector('.list-ch');if(num&&num.textContent!==String(n+1))num.textContent=String(n+1);
  });
  if(oldRow&&oldRow.isConnected&&d.activeElement!==oldRow){try{oldRow.focus({preventScroll:true});}catch(e){oldRow.focus();}}
  var tailFocus=tail.contains(oldFocus),tailKey=tailFocus&&oldFocus.getAttribute('data-rk-key');
  tail.textContent='';
  if(v.scanning)message(tail,'Kanallar yükleniyor… ('+v.channels.length+')'+(v.tasks.length?' · '+v.tasks[0].plugin.name:''));
  else{
    if(!matches.length)message(tail,q?'Aramaya uygun kanal bulunamadı.':'Canlı kanal bulunamadı.');
    if(v.nextTasks.length)button(line(add(tail,'div','rk-pages')),'tv-more','Daha fazla kanal',function(){v.tasks=v.nextTasks;v.nextTasks=[];tvScan(v);});
    if(v.errors.length){message(tail,v.errors.slice(0,3).join(' · '));button(line(add(tail,'div','rk-pages')),'tv-retry','Yenile · bazı kaynaklar yüklenemedi',function(){display(newTV());});}else button(line(add(tail,'div','rk-pages')),'tv-retry','Kanalları yenile',function(){display(newTV());});
  }
  rows=null;rowLookup=null;scroller.scrollTop=keepY;
  if(wanted&&pendingFocusKey===wanted&&keyed(wanted)){pendingFocusKey='';focus(keyed(wanted));}
  else if(restoreCard&&grid.querySelector('.rk-result-row')){restoreCard=false;focus(grid.querySelector('.rk-result-row'));}
  else if(tailFocus)focus(keyed(tailKey)||grid.lastElementChild&&grid.lastElementChild.firstChild||keyed('query'));
  scheduleLayout();
}
// Admin-initiated request, only public channel names. A received snapshot is
// an untrusted draft until the admin explicitly saves an order in the panel.
function maybeSendSnapshot(v){
  var token=snapshotRequest;
  if(!token||snapshotSent===token||snapshotBusy||Date.now()<snapshotRetryAt||!v||!v.scanComplete||!v.channels.length||!w.fetch||!tvPlugins().length)return;
  var names=[],seen=Object.create(null);
  v.channels.forEach(function(c){var n=String(c.item.title||c.item.name||'').trim();if(n&&n.length<=300&&!seen[n]){seen[n]=true;names.push(n);}});
  names=names.slice(0,3000);if(!names.length)return;
  snapshotBusy=token;var controller=typeof w.AbortController==='function'?new w.AbortController():null;
  var timer=w.setTimeout(function(){if(controller)controller.abort();},10000);
  var init={method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:token,names:names})};if(controller)init.signal=controller.signal;
  w.fetch(PANEL_URL+'?channel_snapshot=1',init).then(function(r){if(r.status===409){snapshotSent=token;return;}if(!r.ok)throw Error('HTTP '+r.status);return r.json().then(function(x){if(!x.ok)throw Error('Snapshot failed');snapshotSent=token;});}).catch(function(){snapshotRetryAt=Date.now()+60000;}).then(function(){w.clearTimeout(timer);snapshotBusy='';});
}
function renderTV(){
  var v=view;tvHome=v;v.tvGrid=add(scroller,'div','rk-results-list');v.tvTail=add(scroller,'div');v.rendered=0;v.tvNodes=Object.create(null);v.renderQuery=null;v.scanning=false;
  drawTVList(v);tvScan(v);
}

function renderExplore() {
  add(scroller,'h2','rk-heading','Kategoriler');
  if (!sections.length) { message(scroller,'Kategori bulunamadı.'); return; }
  var list = line(add(scroller,'div','rk-options'),'wrap');
  sections.forEach(function (s,i) { button(list,'section-'+i,s.name,function () { openSection(s); },'rk-option'); });
}
function renderList() {
  var v = view, opts = choices(v.tab);
  if (!clownMode() && opts.length > 1) {
    var chips = line(add(scroller,'div','rk-chips'),'strip'); chips.setAttribute('data-rk-strip','filters');
    opts.forEach(function (s) {
      var key = 'filter-'+s.index;
      var b = button(chips,key,s.name,function () {
        if (v.section.index === s.index) return;
        var next = listView(s,v.tab); next.fromTab = v.fromTab; next.key = key; display(next);
      });
      pressed(b,s.index === v.section.index);
    });
  }
  if(clownMode()){var lineNode=line(add(scroller,'div','rk-options'));button(lineNode,'clown-back','‹ Kanal grupları',clownBackGroup,'rk-option');}
  add(scroller,'h2','rk-heading',v.section.name);
  renderResults();
}
// Match only normalized title and media kind. Keep explicit release years distinct.
function mergedTitleKey(item){
  var title=fold(item.title||item.name||'');
  if(title.normalize)title=title.normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
  title=title.replace(/[\s\-–—_.,:;!?()\[\]{}\/\\'"‘’“”]+/g,' ').trim();
  var kind=fold(item.kind||'');
  kind=/movie|film/.test(kind)?'movie':/series|dizi|anime|cartoon|dorama/.test(kind)?'series':kind;
  return title?kind+'|'+title:'';
}
function uniqueMergedItems(items,existing){
  var seen=Object.create(null);
  existing.forEach(function(r){r.items.forEach(function(it){var key=mergedTitleKey(it);if(key)seen[key]=true;});});
  return items.filter(function(it){var key=mergedTitleKey(it);if(!key||seen[key])return false;seen[key]=true;return true;});
}
// The primary catalog is paged first; the secondary is queried after the last
// primary page, so an alternative never displaces a known primary result.
function mergedSearchPage(v,ticket,onPage,onDone,onError){
  var state=v.mergeState||(v.mergeState={phase:'primary',primary:1,alternative:1});
  function next(){
    if(!valid(ticket))return;
    if(state.phase==='done'){onDone();return;}
    var secondary=state.phase==='alternative';
    if(secondary&&!netflixMerged()){state.phase='done';onDone();return;}
    var page=secondary?state.alternative:state.primary;
    var args={provider:secondary?'':provider,q:v.query,page:page};
    if(secondary)args.catalogPlugin=NETFLIX_ALT_ID;
    var origin={path:'/search',args:args};
    catalogPage(origin.path,args,ticket,function(r){
      if(!valid(ticket))return;
      if(r.error){onError(r.error,secondary);return;}
      var items=uniqueMergedItems(r.items.filter(function(item){return visibleCatalogItem(item,null);}),v.results);
      if(secondary){state.alternative++;if(!r.more||!r.items.length)state.phase='done';}
      else{state.primary++;if(!r.more||!r.items.length)state.phase='alternative';}
      v.more=state.phase!=='done';
      onPage({items:items,origin:origin});
      if(!secondary&&state.phase==='alternative')next();else onDone();
    },true);
  }
  next();
}
function renderSearch() {
  if(view.query){add(scroller,'h2','rk-heading',view.query);renderResults();}
  else focus(keyed('query'));
}
function renderResults() {
  var v = view, ticket = version;
  if(sameStream()&&returnStream.live&&returnStream.view===v&&returnStream.sources){
    button(line(add(scroller,'div','rk-options')),'live-source-options','Yayın kaynakları',function(){var sv=returnStream.sources;sv.recheck=true;push(sv);},'rk-option');
  }
  var grid = add(scroller,'div','rk-results-list'), tail = add(scroller,'div');
  var loading = false;
  function append(result) {
    var start = grid.children.length;
    var frag=d.createDocumentFragment();
    result.items.forEach(function (item,i) { var row=resultRow(frag,'item-'+(i+start),item,v.section,result.origin,i+start);if(clownMode())row.parentNode.setAttribute('data-clown-filter',String(item.title||item.name||''));if(sameStream()&&returnStream.live&&returnStream.view===v&&returnStream.key==='item-'+(i+start))row.setAttribute('aria-current','true'); });
    grid.appendChild(frag);if(clownMode())clownFilter();
    return grid.children[start]&&grid.children[start].firstChild;
  }
  function footer() {
    tail.textContent = '';
    if (!grid.children.length) message(tail,'İçerik bulunamadı.');
    if (v.more) {
      var buttons = line(add(tail,'div','rk-pages'));
      button(buttons,'next-page','Daha fazla göster',function () { fetchPage(true); });
    }
    rows = null;
  }
  function fetchPage(advance) {
    if (loading) return;
    var page = v.lastPage+1, origin = v.query ? {path:'/search', args:{provider:provider,q:v.query,page:page}} : catalogOrigin(v.section,page);
    loading = true; var startKey=v.key, startFocus=d.activeElement;
    tail.textContent = ''; message(tail,'İçerikler yükleniyor…'); rows = null;
    if(mergedNetflixSearch(v)){
      var firstMerged=null;
      mergedSearchPage(v,ticket,function(result){
        v.results.push(result);v.lastPage++;var first=append(result);if(!firstMerged&&first)firstMerged=first;
        tail.textContent='';message(tail,'Diğer sonuçlar kontrol ediliyor…');scheduleLayout();
      },function(){
        loading=false;footer();
        if(d.activeElement===keyed('query')||(w.SakaDeviceKeyboard&&w.SakaDeviceKeyboard.active()))restoreCard=false;
        else if((advance||restoreCard)&&firstMerged&&(v.key===startKey||!root.contains(d.activeElement)||d.activeElement===startFocus)){restoreCard=false;focus(firstMerged);}
        scheduleLayout();
      },function(text,secondary){
        loading=false;v.more=true;tail.textContent='';
        var again=retry(tail,'retry-list',(secondary?'Alternatif katalog: ':'Ana katalog: ')+text,function(){fetchPage(advance);});
        rows=null;if(advance||!root.contains(d.activeElement))focus(again);
      });return;
    }
    catalogPage(origin.path,origin.args,ticket,function (r) {
      loading = false; var wanted = v.key; tail.textContent = '';
      if (r.error) {
        var again = retry(tail,'retry-list',r.error,function () { fetchPage(advance); });
        rows = null; if (advance || !root.contains(d.activeElement)) focus(again);
        return;
      }
      var result = {items:r.items.filter(function(item){return visibleCatalogItem(item,v.section);}),origin:origin};
      v.results.push(result); v.lastPage = page; v.more = r.more && r.items.length > 0;
      var first = append(result); footer();
      if (d.activeElement===keyed('query') || (w.SakaDeviceKeyboard&&w.SakaDeviceKeyboard.active())) {restoreCard=false;}
      else if (advance && (v.key===startKey || !root.contains(d.activeElement) || d.activeElement===startFocus)) focus(first || (grid.lastElementChild&&grid.lastElementChild.firstChild) || keyed('tab-'+v.tab));
      else if (restoreCard && first) { restoreCard = false; focus(first); }
      else if (wanted && wanted.indexOf('item-') === 0 && (pendingFocusKey===wanted||!root.contains(d.activeElement))) {pendingFocusKey='';applyFocus(wanted,first);}
      scheduleLayout();
    },true);
  }
  if(plugin.id===TV_SOURCE_ID&&!netflixMerged())v.results=v.results.filter(function(r){return !(r.origin&&r.origin.args&&r.origin.args.catalogPlugin===NETFLIX_ALT_ID);});
  v.results.forEach(append);
  if (!v.lastPage) fetchPage(false); else footer();
}
function optionsGroup(title, values, selected, onPick) {
  var area = add(scroller,'section','rk-option-group'); add(area,'h3','',title);
  var row = line(add(area,'div','rk-options'),'wrap');
  values.forEach(function (item) {
    var b = button(row,item[0],item[1],function () {
      onPick(item[0]); if (!row.parentNode) return;
      each(row.children,function (node) { pressed(node,node===b); });
    },'rk-option');
    pressed(b,item[0] === selected);
  });
}
function renderSettings() {
  add(scroller,'h2','rk-heading','Katalog ayarları');
  if (providers.length > 1) {
    optionsGroup('İçerik sağlayıcısı',providers.map(function (p,i) { return ['provider-'+i,p]; }),
      'provider-'+providers.indexOf(provider),function (key) {
        var next = providers[Number(key.slice(9))];
        if (next && next !== provider) { saveSetting('provider.'+plugin.id,next); clearData(); display(make('boot')); }
      });
  }
}
function closeSheet() {
  dialog = null;
  if (sheet) { sheet.hidden = true; sheet.textContent = ''; }
  rows = null;
}
function showSheet(title, text, retryAction) {
  if(zapPending){if(!retryAction)return;revealZap();}
  var backKey = dialog ? dialog.backKey : view.key;
  root.hidden = false;
  sheet.textContent = ''; sheet.hidden = false; dialog = {backKey:backKey};
  var box = add(sheet,'div','rk-dialog');
  box.setAttribute('role','dialog'); box.setAttribute('aria-label',title);
  add(box,'h2','',title); message(box,text);
  var buttons = line(add(box,'div','rk-options'));
  var first = retryAction && button(buttons,'retry-play','Yeniden dene',retryAction);
  var dismiss = button(buttons,'cancel','Geri',back);
  rows = null; focus(first || dismiss);
}
function openItem(item, section, origin, directStep) {
  if(view){view.liveOrigin={section:section,origin:origin};view.liveSources=null;view.directLiveStep=!!directStep;}
  snap(); cancelViewWork();
  var ticket = version;
  showSheet(item.title,'Yayın bilgileri yükleniyor…');
  function problem(text) { showSheet(item.title,text,function () { openItem(item,section,origin); }); }
  function detail(entry, allowRefresh) {
    request('/detail',{id:entry.id},ticket,function (r) {
      if (r.error) {
        if (allowRefresh && origin && /expired item/i.test(r.error)) {
          catalogPage(origin.path,origin.args,ticket,function (page) {
            var hit = (page.items || []).filter(function (it) { return it.title === item.title && it.kind === item.kind; })[0];
            if (hit) { item.id = hit.id; detail(item,false); }
            else problem(page.error || 'İçerik sağlayıcının güncel listesinde bulunamadı.');
          },true,true);
        } else problem(r.error);
        return;
      }
      var eps = (Array.isArray(r.episodes)?r.episodes:[]).filter(function (ep) { return ep && ep.id; });
      if (!eps.length) { problem('Oynatılabilir bölüm bulunamadı.'); return; }
      var live = isLive({kind:r.kind || item.kind},section);
      var kind = String(r.kind || item.kind || '');
      var series = !live && !/movie/i.test(kind) && (/series|anime|cartoon|dorama/i.test(kind) ||
        section && groupOf(section)==='series');
      if (eps.length === 1 && live) { loadStreams(item,eps[0],live,section,origin); return; }
      var next = make('episodes',view.tab);
      next.item = item; next.title = r.title || item.title; next.entries = live ? eps : orderEpisodes(eps); next.live = live; next.film=!live&&!series; next.origin = origin; next.section = section;
      var savedIndex=live?-1:lastEpisode(item,next.entries);
      if(!live&&next.film&&next.entries.length===1)savedIndex=0;
      if(savedIndex>=0)next.index=savedIndex;
      push(next);
      if(savedIndex>=0)loadStreams(item,next.entries[savedIndex],false,section,origin);
    },true);
  }
  detail(item,true);
}
function refreshItem(item,section,origin) {
  if(tvMode()&&tvHome&&tvHome.selectedEntry){var entry=tvHome.selectedEntry;trail=[];display(tvHome);openTVChannel(entry);return;}
  while (choiceView(view) && trail.length) view = trail.pop();
  display(view); openItem(item,section,origin);
}
function loadStreams(item, ep, live, section, origin, refreshing, previous) {
  snap(); cancelViewWork();
  var ticket = version;
  showSheet(ep.title || item.title,'Yayın hazırlanıyor…');
  var fastFirst=!!(live && plugin && plugin.id==='DaddyLiveProvider' && !refreshing);
  request('/play',{id:ep.id,fastFirst:fastFirst?'1':'0'},ticket,function (r) {
    var streams = (Array.isArray(r.streams)?r.streams:[]).filter(function (s) { return s && /^https:\/\//i.test(s.url || ''); });
    if (r.error || !streams.length) {
      var expired = /expired item/i.test(r.error || '');
      showSheet(item.title,expired ? 'Bölüm listesi yenilenmeli.' : r.error || 'Bu içerik için oynatılabilir yayın bulunamadı.',function () {
        if (expired) refreshItem(item,section,origin);
        else loadStreams(item,ep,live,section,origin,refreshing,previous);
      });
      return;
    }
    if (refreshing) {
      var index = sourceIndex(previous,streams);
      refreshing.entries=streams; refreshing.partial=!!r.partial; refreshing.recheck=false; refreshing.fetched=Date.now();
      refreshing.index=index<0?0:index; display(refreshing);
      if(index>=0) play(streams[index],item,ep,live);
      return;
    }
    if (!live && view.type==='episodes') { view.alternatives={ep:ep,entries:streams,fetched:Date.now()}; play(streams[0],item,ep,false); return; }
    if ((streams.length === 1 && !fastFirst) || (live&&(zapPending||view.directLiveStep))) {
      if(live&&(zapPending||view.directLiveStep)&&(streams.length>1||r.partial)){var alt=make('sources',view.tab);alt.item=item;alt.ep=ep;alt.title=item.title||ep.title;alt.live=true;alt.entries=streams;alt.section=section;alt.origin=origin;alt.fetched=Date.now();alt.partial=!!r.partial;view.liveSources=alt;}
      play(streams[0],item,ep,live); return;
    }
    var next = make('sources',view.tab);
    next.item = item; next.ep = ep; next.title = item.title || ep.title; next.live = live; next.entries = streams;
    next.section=section; next.origin=origin; next.fetched=Date.now(); next.partial=!!r.partial;
    push(next);
    if(fastFirst)play(streams[0],item,ep,live);
  },true);
}
function choiceView(v) { return !!v && (v.type === 'episodes' || v.type === 'sources'); }
function numberField(value) { return /^\d+$/.test(String(value)) ? Number(value) : null; }
function episodeInfo(ep,i) {
  var title = String(ep.title || '').trim(), season=numberField(ep.season), episode=numberField(ep.episode);
  var prefix=/^S\s*(\d+)\s*[-. ]*\s*[BE]\s*(\d+)\b[\s:·–—-]*/i.exec(title);
  if (prefix) { season=Number(prefix[1]); episode=Number(prefix[2]); title=title.slice(prefix[0].length).trim(); }
  var generic=/^(?:Bölüm|Bolum|Episode)\s*(\d+)$/i.exec(title);
  if (episode===null && generic) episode=Number(generic[1]);
  var simple=!title || !!generic && Number(generic[1])===episode;
  var detail=season!==null ? season+'. Sezon' : '';
  if (!simple && episode!==null) detail+=(detail?' · ':'')+episode+'. Bölüm';
  return {season:season,episode:episode,label:simple?'Bölüm '+(episode!==null?episode:i+1):title,detail:detail,
    key:episode!==null ? season+'/'+episode : fold(title)||ep.id};
}
function orderEpisodes(eps) {
  var items=eps.map(function(ep,i) { return {entry:ep,info:episodeInfo(ep,i),order:i}; });
  if (items.some(function(x){return x.info.episode===null;})) return eps;
  items.sort(function(a,b){return (a.info.season||0)-(b.info.season||0) || a.info.episode-b.info.episode || a.order-b.order;});
  return items.map(function(x){return x.entry;});
}
function sourceIndex(source,entries) {
  if (!source) return -1;
  var original = entries.indexOf(source); if (original >= 0) return original;
  var matched=-1,count=0;
  for (var i=0;i<entries.length;i++) {
    var s=entries[i];
    if (s.name!==source.name || s.quality!==source.quality || s.type!==source.type) continue;
    if (s.url===source.url && s.agent===source.agent && s.referer===source.referer && (s.origin||'')===(source.origin||'')) return i;
    matched=i; count++;
  }
  return count===1 ? matched : -1;
}
function sourceText(v,entry,i) {
  var title=String(entry.name || entry.title || 'Kaynak '+(i+1)), source=provider || plugin.name;
  var split=title.indexOf(' - ');
  if (split>0) {
    var prefix=title.slice(0,split), id=fold(prefix).replace(/\s+/g,'');
    if ([provider,plugin.id,plugin.name].some(function(s){return fold(s).replace(/\s+/g,'')===id;})) {
      source=prefix; title=title.slice(split+3)||title;
    }
  }
  return {label:title,detail:v.ep && !v.live && v.ep.title && v.ep.title!==v.item.title ? v.ep.title : source,
    quality:numberField(entry.quality)>0 ? entry.quality+'p' : ''};
}
function phoneDock() {
  return w.bIsAndroidTv!==true && w.bIsAndroidTv!=='true' && !!d.body && d.body.classList.contains('mobile') && w.innerHeight>w.innerWidth;
}
function removeChoicePanel() {
  var p=choicePanel;
  if (!p) return;
  choicePanel=null; p.head.remove(); p.list.remove();
  if (p.image) p.image.onload=null;
  d.body.classList.remove('saka-rectv-choices'); root.classList.remove('rk-list-sheet');
  p.host.scrollTop=p.priorScroll;
}
function attachChoicePanel() {
  var p=choicePanel;
  if (!p || p.list.parentNode===p.host) return;
  p.host.appendChild(p.list); p.host.scrollTop=p.view.y;
  if (open && !dialog) { w.oSelectedItem = null; selectChoice(p.view.index,true); }
}
function selectChoice(index,focusRow) {
  var p=choicePanel;
  if (!p) return;
  index=Math.max(p.sources?-2:-1,Math.min(p.list.children.length-1,Number(index)||0));
  var row=index===-2?p.sources:index<0?p.back:p.list.children[index];
  if (!row) return;
  if (p.selected && p.selected!==row) { p.selected.classList.remove('selected'); p.selected.tabIndex=-1; }
  p.selected=row; p.view.index=index; row.classList.add('selected'); row.tabIndex=0;
  if (focusRow) {
    try { row.focus({preventScroll:true}); } catch(ignore) { row.focus(); }
    if (index>=0) {
      var r=row.getBoundingClientRect(), box=p.host.getBoundingClientRect(), scale=box.height/p.host.offsetHeight||1;
      var delta=r.top<box.top?r.top-box.top:r.bottom>box.bottom?r.bottom-box.bottom:0;
      if (delta) p.host.scrollTop+=delta/scale;
    }
  }
}
function useChoice(index) {
  if(!choicePanel || dialog)return;
  var v=choicePanel.view;
  if (!open) {
    if (!sameStream()) { removeChoicePanel(); return; }
    resumeCatalog(true);
  }
  if (dialog || view!==v) return;
  selectChoice(index,false);
  if(index===-2){
    if(v.type==='sources'&&v.partial){loadStreams(v.item,v.ep,v.live,v.section,v.origin,v,null);return;}
    var alt=v.alternatives;if(!alt)return;
    var next=make('sources',v.tab);next.item=v.item;next.ep=alt.ep;next.title=v.title;next.live=false;next.entries=alt.entries;next.section=v.section;next.origin=v.origin;next.fetched=alt.fetched;
    push(next);return;
  }
  if (index<0) { if(v.type==='sources'&&trail.length&&trail[trail.length-1].type==='episodes')display(trail.pop());else showRecommendations(); return; }
  var entry=v.entries[index];
  if (v.type==='episodes') {if(sameStream()&&returnStream.item===v.item&&returnStream.ep.id===entry.id)return;loadStreams(v.item,entry,v.live,v.section,v.origin);}
  else if (v.recheck || Date.now()-v.fetched>300000) loadStreams(v.item,v.ep,v.live,v.section,v.origin,v,entry);
  else play(entry,v.item,v.ep,v.live);
}
function renderChoices(v,grabFocus) {
  var host=d.getElementById('channel_list'), area=d.getElementById('list_container_scrollarea'), p=choicePanel;
  if (!p || p.view!==v || p.entries!==v.entries) {
    removeChoicePanel();
    var episodes=v.type==='episodes' && !v.live && !v.film, counts=Object.create(null), seen=Object.create(null);
    var labels=v.entries.map(function(entry,i){
      if(v.film)return {label:v.entries.length===1?v.item.title:entry.title||v.item.title+' · '+(i+1),detail:'Film'};if (!episodes) return sourceText(v,entry,i);
      var info=episodeInfo(entry,i); counts[info.key]=(counts[info.key]||0)+1; return info;
    });
    var head=el('div'); head.id='rk-channel-head';
    var prev=trail[trail.length-1],backLabel=v.type==='sources'&&prev&&prev.type==='episodes'?'← Bölümlere dön':'← Önerilenlere dön';
    var goBack=add(head,'button','rk-channel-back',backLabel); goBack.type='button';
    goBack.setAttribute('aria-label',v.type==='sources' && trail.length && trail[trail.length-1].type==='episodes' ? 'Bölümlere dön' : 'Kataloğa dön');
    goBack.addEventListener('click',function(e){eat(e);useChoice(-1);});
    var heading=add(head,'div','rk-channel-heading');
    var title=add(heading,'h2','',v.title||v.item.title); title.title=title.textContent;
    var countText=v.film?'Film':episodes?Object.keys(counts).length+' bölüm':v.entries.length+' yayın kaynağı';
    add(heading,'small','',plugin.name+' · '+countText);
    var list=el('ul');list.id='rk-channel-choices';list.setAttribute('aria-label',title.textContent+' · '+countText);
    var initials=String(v.item.title||plugin.name).trim().split(/\s+/).slice(0,2).map(function(s){return s.slice(0,1);}).join('').toUpperCase();
    var fragment=d.createDocumentFragment();
    labels.forEach(function(info,i){
      var row=add(fragment,'li');row.dataset.rkIndex=String(i);row.setAttribute('role','button');row.tabIndex=-1;
      add(row,'span','list-ch',String(i+1)).setAttribute('aria-hidden','true');
      add(row,'div','nav_logo',initials).setAttribute('aria-hidden','true');
      var copy=add(row,'span','st-channel-copy');add(copy,'span','list-title',info.label);
      var detail=info.detail;
      if (episodes && counts[info.key]>1) {
        seen[info.key]=(seen[info.key]||0)+1;detail+=(detail?' · ':'')+'Seçenek '+seen[info.key]+'/'+counts[info.key];
      }
      if (detail) add(copy,'small','st-channel-sub',detail);
      if (info.quality) add(row,'span','rk-channel-quality',info.quality);
      row.setAttribute('aria-label',[info.label,detail,info.quality].filter(Boolean).join(', '));
    });
    list.appendChild(fragment);
    var listTouch=null;
    list.addEventListener('touchstart',function(e){listTouch=e.touches.length===1?e.touches[0]:null;},{passive:true});
    list.addEventListener('touchcancel',function(){listTouch=null;},{passive:true});
    list.addEventListener('touchend',function(e){var start=listTouch,end=e.changedTouches[0];listTouch=null;if(!start||!end||start.identifier!==end.identifier)return;var dx=end.clientX-start.clientX,dy=end.clientY-start.clientY;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.5){eat(e);suppressClickUntil=Date.now()+350;panelBack(dx<0,dx>0);}},{passive:false});
    list.addEventListener('click',function(e){
      var row=e.target.closest('li[data-rk-index]');eat(e);if(e.detail&&Date.now()<suppressClickUntil)return;if(row)useChoice(Number(row.dataset.rkIndex));
    });
    p=choicePanel={view:v,entries:v.entries,host:host,priorScroll:host.scrollTop,head:head,back:goBack,list:list};
    list.classList.toggle('rk-live-choices',!!v.live);
    if (/^https?:\/\//i.test(v.item.poster||'')) {
      p.image=new Image();
      p.image.onload=function(){
        if(choicePanel!==p)return;
        list.style.setProperty('--rk-choice-poster','url('+JSON.stringify(p.image.src)+')');
        list.classList.add('rk-has-poster');
      };
      p.image.src=v.item.poster;
    }
    d.body.classList.add('saka-rectv-choices');area.appendChild(head);host.appendChild(list);host.scrollTop=v.y;
  }
  root.classList.add('rk-list-sheet');root.hidden=true;d.body.classList.remove('saka-rk-home','saka-rk-browse');
  if(p.active){p.active.classList.remove('active');p.active.removeAttribute('aria-current');p.active=null;}
  if(sameStream() && returnStream.item===v.item){
    var activeIndex=v.type==='sources'?(returnStream.ep.id===v.ep.id?sourceIndex(returnStream.source,v.entries):-1):
      v.entries.findIndex(function(entry){return entry.id===returnStream.ep.id;});
    if(activeIndex>=0){p.active=p.list.children[activeIndex];p.active.classList.add('active');p.active.setAttribute('aria-current','true');}
  }
  var hasAlt=(v.type==='sources'&&v.partial)||(v.type==='episodes' && v.alternatives && v.alternatives.entries.length>1);
  if(hasAlt&&!p.sources){p.sources=add(p.head,'button','rk-channel-source',v.partial?'Tüm kaynakları getir':'Kaynaklar');p.sources.type='button';p.sources.tabIndex=-1;p.sources.addEventListener('click',function(e){eat(e);useChoice(-2);});}
  else if(!hasAlt&&p.sources){p.sources.remove();p.sources=null;}
  selectChoice(v.index,grabFocus);
}
function closeChoicesToPlayer() {
  if(open)leaveLayer(true);else removeChoicePanel();
  if(w.bNavOpened)w.hideNav();
  if(sameStream() && phoneDock() && choiceView(returnStream.view))renderChoices(returnStream.view,false);
}
function showRecommendations(){
  if(!open)return;var home=tvMode()?(tvHome||newTV()):view&&view.type==='home'?view:trail.filter(function(v){return v.type==='home';})[0]||make('home');trail=[];playerList=null;display(home);
}
function returnToPlaying(){
  if(open&&clownMode()){closeChoicesToPlayer();return true;}
  if(open && !tvMode() && !choiceView(view) && sameStream()){resumeCatalog(true);return true;}
  closeChoicesToPlayer();return true;
}
function closeMenuByBack(){
  if(dialog){back();return;}
  if(clownBackGroup())return;
  closeChoicesToPlayer();
  if(typeof w.sakaCancelExit==='function')w.sakaCancelExit();
}
function returnFromGroups(){
  if(open || !w.bNavOpened || !w.bGroupsOpened || !groupReturn || !plugin || !reopenPlugin || groupReturn.id!==plugin.id)return false;
  var saved=groupReturn;groupReturn=null;
  trail=saved.trail.slice();enterLayer();if(clownList(saved.view)&&!clownSections().some(function(s){return s.index===saved.view.section.index;})){trail=[];display(make('home'));}else display(saved.view);return true;
}
function panelBack(toPlayer,towardGroups) {
  if(toPlayer && returnFromGroups())return true;
  if(!choicePanel || (w.bGroupsOpened && !open))return false;
  if(!open){if(!reopenPlugin||!sameStream())return false;resumeCatalog(true);}
  if(dialog)back();
  else if(towardGroups){if(view.type==='sources'&&trail.length&&(trail[trail.length-1].type==='episodes'||view.live&&isLiveList(trail[trail.length-1])))display(trail.pop());else showRecommendations();}
  else if(toPlayer)closeChoicesToPlayer();
  else closeChoicesToPlayer();
  return true;
}
function panelKey(k,reverse) {
  var p=choicePanel,i=p.view.index||0,last=p.list.children.length-1;
  if(k===37||k===39){panelBack(k===39,k===37);return;}
  if(k===36||k===35)i=k===36?0:last;
  else if(k===9)i=reverse?(i<=(p.sources?-2:-1)?last:i-1):(i>=last?(p.sources?-2:-1):i+1);
  else {
    var up=k===38||k===33||k===1011,page=k===33||k===34||k===1011||k===1012;
    var step=page?Math.max(1,Math.floor(p.host.clientHeight/(p.list.firstChild.offsetHeight||58))):1;
    i=Math.max(page?0:p.sources?-2:-1,Math.min(last,i+(up?-step:step)));
  }
  selectChoice(i,true);
}
function pluginLiveInfo(){
  var c=w.aCurrentChannel;return c&&!c.isVod&&c.sakaPluginLive?c.sakaPluginLive:null;
}
function liveInfoFor(from,item,ep){
  var list=liveRows(from),at=list.findIndex(function(row){return row.key===from.key&&row.item.id===item.id;});
  if(at<0)at=list.findIndex(function(row){return row.item.id===item.id&&row.item.title===item.title;});
  function label(row,n){return row?(n+1)+'. '+String(row.item.title||row.item.name||''):'';}
  return {group:displayName(plugin),name:String(item.title||ep.title||''),number:at<0?'':String(at+1),prev:at>0?label(list[at-1],at-1):'',next:at>=0&&at+1<list.length?label(list[at+1],at+1):''};
}
function safeLiveLogo(url){return /^https?:\/\//i.test(String(url||''))?String(url):'';}
function liveLogoNode(url,style){
  var img=d.createElement('img');img.alt='';img.decoding='async';img.style.cssText=style;img.style.visibility='hidden';
  img.onload=function(){img.style.visibility='visible';};img.onerror=function(){img.style.display='none';};
  if(url){try{img.src=w.SakaLogo&&w.SakaLogo.url?w.SakaLogo.url(url):url;}catch(ignore){img.style.display='none';}}else img.style.display='none';
  return img;
}
function fitPluginCover(){
  var player=d.getElementById('player');if(!player)return;
  var r=player.getBoundingClientRect();
  if(pluginCover){var q=phoneDock()?r:{left:0,top:0,width:w.innerWidth,height:w.innerHeight};pluginCover.style.left=q.left+'px';pluginCover.style.top=q.top+'px';pluginCover.style.width=q.width+'px';pluginCover.style.height=q.height+'px';}
  if(portraitInfo){portraitInfo.style.left=(r.left+8)+'px';portraitInfo.style.top=Math.max(r.top,r.bottom-58)+'px';portraitInfo.style.width=Math.max(0,r.width-16)+'px';}
}
function hidePluginCover(){w.clearTimeout(pluginCoverTimer);pluginCoverTimer=0;pluginCoverChannel=null;if(pluginCover){pluginCover.remove();pluginCover=null;}}
function hidePortraitLiveInfo(){w.clearTimeout(portraitInfoTimer);portraitInfoTimer=0;if(portraitInfo){portraitInfo.remove();portraitInfo=null;}}
function showPluginCover(channel){
  hidePluginCover();if(!channel||!d.body)return;
  var box=d.createElement('div');box.id='saka-plugin-live-cover';box.setAttribute('role','status');box.style.cssText='position:fixed;z-index:19;background:#111b2b;color:#eef5ff;display:flex;align-items:center;justify-content:center;flex-direction:column;pointer-events:none;text-align:center;overflow:hidden;box-sizing:border-box';
  var logo=safeLiveLogo(channel.logo),img=liveLogoNode(logo,'display:block;max-width:42%;max-height:38%;width:auto;height:auto;object-fit:contain');box.appendChild(img);
  var fallback=d.createElement('div');fallback.textContent=channel.name||'Kanal';fallback.style.cssText='font:600 clamp(15px,2.6vw,26px)/1.4 Arial,sans-serif;padding:8px 12px;max-width:85%;overflow-wrap:anywhere';box.appendChild(fallback);
  if(logo){img.onload=function(){img.style.visibility='visible';fallback.style.display='none';};img.onerror=function(){img.style.display='none';fallback.style.display='block';};if(img.complete&&img.naturalWidth>0)img.onload();}
  var status=d.createElement('div');status.textContent='Yayın açılıyor…';status.style.cssText='font:14px/1.4 Arial,sans-serif;color:#b9cde5;margin-top:8px';box.appendChild(status);
  pluginCover=box;pluginCoverChannel=channel;d.body.appendChild(box);fitPluginCover();pluginCoverTimer=w.setTimeout(hidePluginCover,120000);
}
function showPortraitLiveInfo(){
  var c=w.aCurrentChannel;if(!pluginLiveInfo()||!phoneDock()||!d.body)return false;
  hidePortraitLiveInfo();var box=d.createElement('div');box.id='saka-plugin-portrait-info';box.setAttribute('role','status');box.style.cssText='position:fixed;z-index:30;box-sizing:border-box;min-height:46px;max-height:58px;padding:7px 12px;display:flex;align-items:center;gap:10px;background:rgba(17,27,43,.88);border:1px solid rgba(121,176,224,.32);border-radius:10px;color:#fff;pointer-events:none;overflow:hidden;font:600 15px/1.2 Arial,sans-serif';
  box.appendChild(liveLogoNode(safeLiveLogo(c.logo),'width:38px;height:34px;object-fit:contain;flex:0 0 38px'));
  var title=d.createElement('span');title.textContent=c.name||'Kanal';title.style.cssText='overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0';box.appendChild(title);portraitInfo=box;d.body.appendChild(box);fitPluginCover();
  var seconds=w.SakaTemplateSettings?Number(w.SakaTemplateSettings.get('osd')):3;portraitInfoTimer=w.setTimeout(hidePortraitLiveInfo,(isFinite(seconds)&&seconds>0?Math.min(seconds,60):3)*1000);return true;
}
function installLiveInfoHooks(){
  function wrap(name,after){var old=w[name];if(typeof old!=='function'||old.sakaPluginLiveInfo)return;var fn=function(){return after(old,this,arguments);};fn.sakaPluginLiveInfo=true;w[name]=fn;}
  wrap('channelPlayingCallback',function(old,ctx,args){var c=pluginCoverChannel,active=c&&c===w.aCurrentChannel;var result=old.apply(ctx,args);if(active&&pluginCoverChannel===c&&c===w.aCurrentChannel){hidePluginCover();if(phoneDock()){if(!dialog&&!blockedZap()&&(!open||liveSession()&&view===returnStream.view))showPortraitLiveInfo();}else if(!open&&!w.bNavOpened&&!blockedZap()&&w.showChannelName)w.showChannelName('rectv');}return result;});
  wrap('showChannelError',function(old,ctx,args){hidePluginCover();hidePortraitLiveInfo();return old.apply(ctx,args);});
  wrap('stopStream',function(old,ctx,args){hidePluginCover();hidePortraitLiveInfo();return old.apply(ctx,args);});
  wrap('hideChannelName',function(old,ctx,args){hidePortraitLiveInfo();return old.apply(ctx,args);});
}
function mediaOriginHeaders(stream) {
  var origin=String(stream.origin||'');
  if(!origin)return '';
  if(origin.length>512||!/^[\x21-\x7e]+$/.test(origin))throw new Error('Origin biçimi uyumsuz.');
  var parsed=new URL(origin);
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash||!/^https:\/\/[^/?#]+$/.test(origin))throw new Error('Origin biçimi uyumsuz.');
  return 'Origin='+encodeURIComponent(origin);
}
function play(stream, item, ep, live) {
  try {
    var bridge = w.m3uConnector;
    if (!bridge || typeof bridge.loadVideo !== 'function') throw new Error('Oynatıcıya ulaşılamadı.');
    var title = live?(item.title||ep.title):(ep.title||item.title), logo = live?safeLiveLogo(item.poster):item.poster||'';
    var extraHeaders=mediaOriginHeaders(stream);
    if (w.SakaYoutube) w.SakaYoutube.leave();
    if (w.SakaFilm) w.SakaFilm.leave();
    if (w.SakaMultiView && w.SakaMultiView.isActive()) w.SakaMultiView.exit(true);
    if (w.stopStream) w.stopStream();
    if (w.SakaWebPlayer && w.SakaWebPlayer.isActive()) w.SakaWebPlayer.cancel();
    if (w.iReconnectTimer) { w.clearTimeout(w.iReconnectTimer); w.iReconnectTimer = false; }
    w.iCurrentChannel = false; w.bChannelHasEpg = false; w.bPlaying = false;
    w.aSubTitleTracks = []; w.aAudioTracks = []; w.aVideoTracks = []; w.bTrackInfoLoaded = false;
    var episodeView=view.type==='episodes'?view:trail.length&&trail[trail.length-1].type==='episodes'?trail[trail.length-1]:null;
    var stable=!live?episodeIdentity(item,ep,false,episodeView&&episodeView.entries):'';
    w.aCurrentChannel = {url:stream.url,name:title,group:plugin.name,logo:logo,isVod:!live,ua:stream.agent||'',ref:stream.referer||'',headers:extraHeaders};
    if(stable)w.aCurrentChannel.sakaPluginKey=stable;
    if(live)w.aCurrentChannel.sakaPluginLive={group:displayName(plugin),name:title,number:'',prev:'',next:''};
    w.sCurrentChannelName = title; w.sCurrentChannelGroup = plugin.name; w.sCurrentChannelLogo = logo;
    w.sCurrentVideoEngine = stream.type === 'M3U8' ? 'hls' : 'mp4';
    if (typeof bridge.setLivePlayback === 'function') bridge.setLivePlayback(!!live);
    if (typeof bridge.setChannelCustomData === 'function') bridge.setChannelCustomData(stream.agent || '',stream.referer || '',extraHeaders);
    if(!live&&w.SakaFilmResume)w.SakaFilmResume.prepareLoad(stream.url,true);
    else if(typeof bridge.setVodResumeHold==='function')bridge.setVodResumeHold('');
    if(live){installLiveInfoHooks();showPluginCover(w.aCurrentChannel);}
    bridge.loadVideo(stream.url,title,plugin.name,logo);
    w.bPlaying = true; if(!live)rememberRecent(item,view.section,view.origin); if(!live)rememberEpisode(item,ep,episodeView&&episodeView.entries); snap();
    var from = view, parents = trail.slice(), liveSourceView=live&&(view.type==='sources'?view:view.liveSources&&view.liveSources.item.id===item.id?view.liveSources:null);
    if (from.type === 'sources') {
      from.recheck = true;
      if (!live && parents.length && parents[parents.length-1].type === 'episodes') {var sourceView=from;from=parents.pop();from.alternatives={ep:ep,entries:sourceView.entries,fetched:sourceView.fetched};}
    }
    if(live){var saved=liveCatalog(from,parents,item);from=saved.view;parents=saved.trail;w.aCurrentChannel.sakaPluginLive=liveInfoFor(from,item,ep);}
    var wasZapping=!!zapPending;zapPending=null;if(view)view.directLiveStep=false;
    returnStream = {url:stream.url,plugin:plugin.id,name:plugin.name,item:item,ep:ep,source:stream,view:from,live:!!live,
      trail:parents,index:from.index,y:from.y,key:from.key,sources:liveSourceView||null};
    reopenPlugin=true;
    if(!live&&choiceView(from)){
      var idx=from.entries.findIndex(function(e){return e.id===ep.id;});if(idx>=0){from.index=idx;returnStream.index=idx;}
      trail=parents;playerList=from;display(from);
      if(choicePanel){returnStream.y=choicePanel.host.scrollTop;from.y=returnStream.y;}
    }else if(live&&isLiveList(from)&&!tvMode()&&phoneDock()){
      trail=parents;if(wasZapping)enterLayer();display(from);autoLiveDock=true;returnStream.y=from.y;
      var activeLive=keyed(from.key);if(activeLive){activeLive.setAttribute('aria-current','true');focus(activeLive);}
    }else if(live&&tvMode()&&from.type==='tv'&&phoneDock()){
      // Portrait has a permanent channel dock. Do not expose the old IPTV UL.
      // Resume only the unfinished scan; retain the existing rows, search and scroll.
      if(wasZapping){enterLayer();display(from);autoLiveDock=true;showPortraitLiveInfo();return;}
      closeSheet();autoLiveDock=true; from.scanning=false; from.scanTicket=-1;
      each(from.tvGrid.querySelectorAll('[aria-current]'),function(n){n.removeAttribute('aria-current');});
      var active=keyed(from.key);if(active){active.setAttribute('aria-current','true');focus(active);}
      snap();returnStream.y=from.y;tvScan(from);
    }else{
      if(live&&isLiveList(from)){view=from;trail=parents;}
      leaveLayer(true);if(w.bNavOpened&&w.hideNav)w.hideNav();
      if(choiceView(from)&&phoneDock())renderChoices(from,false);
    }
    // The native channel-name OSD clears nav even for plugin streams.
    if(live){if(phoneDock())showPortraitLiveInfo();else if(w.showChannelName&&!open)w.showChannelName('rectv');}
  } catch (error) {
    hidePluginCover();hidePortraitLiveInfo();
    showSheet(item.title,'Oynatıcı açılamadı. '+error.message,function () { loadStreams(item,ep,live,view.section,view.origin,view.type==='sources'?view:null,stream); });
  }
}
function sameStream() {
  var ch = w.aCurrentChannel;
  return !!(returnStream && plugin && returnStream.plugin === plugin.id && ch && ch.url === returnStream.url && ch.group === returnStream.name);
}
function resumeCatalog(fromPlayer) {
  if (!sameStream()) return;
  var saved=returnStream;
  trail=saved.trail.slice(); saved.view.index=saved.index; saved.view.y=saved.y;if(saved.live&&saved.key)saved.view.key=saved.key;
  if(clownList(saved.view)&&!clownSections().some(function(s){return s.index===saved.view.section.index;})){trail=[];enterLayer();display(make('home'));return;}
  if(fromPlayer) exitToGroups=false;
  playerList=fromPlayer && choiceView(saved.view) ? saved.view : null;
  enterLayer(); display(saved.view);
}
function canShowGroups() {
  return open && !dialog && typeof w.sakaShowRekTVGroups === 'function';
}
function showGroups() {
  if (!canShowGroups()) return;
  if(clownBackGroup())return;
  snap();groupReturn={id:plugin.id,view:view,trail:trail.slice()};
  leaveLayer(true);
  w.sakaShowRekTVGroups(plugin.id);
}
function openPlayingList() {
  if(zapPending){cancelZap();}
  if (open) return true;
  if(returnFromGroups())return true;
  groupReturn=null;
  if(!reopenPlugin||!plugin||!enabledGroup(plugin.id))return false;
  if(sameStream()){resumeCatalog(true);return true;}
  if(tvMode()){trail=[];enterLayer();display(tvHome||newTV());return true;}
  if(browseMemory&&browseMemory.id===plugin.id&&provider&&sections.length){
    trail=browseMemory.trail.slice();enterLayer();if(clownList(browseMemory.view)&&!clownSections().some(function(s){return s.index===browseMemory.view.section.index;})){trail=[];display(make('home'));}else display(browseMemory.view);return true;
  }
  begin(plugin.id);return open;
}
function preferredNode() {
  if (dialog) return sheet.querySelector('button');
  return keyed(view.key) || scroller.querySelector('.rk-card, .rk-result-row, input, .rk-option') || keyed('query') || scroller.querySelector('button');
}
function focusRows() {
  if (rows) return rows;
  rows = [];
  var headerTabs = [], headerTools = [], content = [];
  each((dialog ? sheet : root).querySelectorAll('[data-rk-line]'),function (group) {
    var nodes = Array.prototype.slice.call(group.querySelectorAll('[data-rk-key]'));
    if (!nodes.length || !group.offsetWidth) return;
    var mode = group.getAttribute('data-rk-line');
    if (group.closest('.rk-head-search')) rows.push(nodes);
    else if (mode === 'tools') headerTools = nodes;
    else if (mode === 'tabs') headerTabs = nodes;
    else if (mode === 'grid') {
      var count = columns();
      for (var i=0;i<nodes.length;i+=count) content.push(nodes.slice(i,i+count));
    } else if (mode === 'wrap') {
      var sub = [], top;
      nodes.forEach(function (n) {
        var t = n.offsetTop;
        if (sub.length && Math.abs(top-t)>3) { content.push(sub); sub = []; }
        sub.push(n); top = t;
      });
      if (sub.length) content.push(sub);
    } else content.push(nodes);
  });
  if (headerTools.length && headerTabs.length) {
    if (Math.abs(tools.getBoundingClientRect().top-nav.getBoundingClientRect().top)<16) rows.push(headerTabs.concat(headerTools));
    else rows.push(headerTools,headerTabs);
  } else if (headerTools.length || headerTabs.length) rows.push(headerTabs.concat(headerTools));
  rows = rows.concat(content);
  rowLookup = typeof WeakMap==='function' ? new WeakMap() : null;
  if(rowLookup) rows.forEach(function(row,i){row.forEach(function(node,j){rowLookup.set(node,[i,j]);});});
  return rows;
}
function nearest(lineNodes,x) {
  var hit = lineNodes[0], best = Infinity;
  lineNodes.forEach(function (node) {
    var b = node.getBoundingClientRect(), dist = Math.abs((b.left+b.right)/2-x);
    if (dist<best) { best=dist; hit=node; }
  });
  return hit;
}
function moveFocus(k, reverse) {
  var lines = focusRows(), target = d.activeElement, ri = -1, ci = -1;
  var cached=rowLookup && target && rowLookup.get(target);
  if(cached){ri=cached[0];ci=cached[1];}
  else for (var j=0;j<lines.length;j++) {
    var index = lines[j].indexOf(target);
    if (index>=0) { ri=j; ci=index; break; }
  }
  if (ri<0 || !lines.length) { focus(preferredNode()); return; }
  var last=lines.length-1, row=lines[ri], dest;
  if (k===9) {
    var all = [].concat.apply([],lines), at=all.indexOf(target)+(reverse?-1:1);
    dest=all[(at+all.length)%all.length];
  } else if (k===36 || k===35) {
    dest=k===36?lines[0][0]:lines[last][lines[last].length-1];
  } else if (k===37 || k===39) {
    if (k===37 && ci===0 && !dialog && canShowGroups()) { inputLatch.left=Date.now();showGroups(); return; }
    if (k===39 && ci===row.length-1 && !dialog && sameStream() && !reverse) { inputLatch.right=Date.now();returnToPlaying();return; }
    dest=row[Math.max(0,Math.min(row.length-1,ci+(k===37?-1:1)))];
  } else {
    var box=target.getBoundingClientRect(), down=k===40 || k===34 || k===1012;
    var page=k===33 || k===34 || k===1011 || k===1012;
    var step=page?Math.max(2,Math.floor(scroller.clientHeight/Math.max(54,box.height))):1;
    var next=Math.max(0,Math.min(last,ri+(down?step:-step)));
    dest=next===ri?target:lines[next].length===1?lines[next][0]:nearest(lines[next],(box.left+box.right)/2);
  }
  if(dest!==target)focus(dest);
}
function eat(e) { if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation(); }
function backCode(k) { return [999,4,8,27,97,113,132,461,10009,1017].indexOf(k)>=0; }
function route(e) {
  var k=w.SakaRemoteInput ? w.SakaRemoteInput.key(e) : e.keyCode || e.which;
  if(!w.SakaRemoteInput && e.sakaRemoteCode){k=({19:38,20:40,21:37,22:39,23:13,66:13,96:13,97:999,4:999})[k]||k;}
  var editing=d.activeElement&&d.activeElement.tagName==='INPUT';
  if(editing && !w.SakaDeviceKeyboard && (e.key==='Backspace'||e.key==='Delete'||e.key&&e.key.length===1)){e.stopImmediatePropagation();return;}
  var ok=k===13 || k===23 || k===66 || k===160, isBack=backCode(k), command=ok?'ok':isBack?'back':k===37?'left':k===39?'right':'';
  var repeat=e.repeat || e.sakaRemoteRepeat;
  // Consume paired release/repeat events even if the action just closed the catalog.
  if (command && inputLatch[command]) {
    if (e.type==='keyup') { delete inputLatch[command]; eat(e); return; }
    if (e.type==='keypress' || repeat || e.type==='keydown' && Date.now()-inputLatch[command]<95) { eat(e); return; }
    delete inputLatch[command];
  }
  if(zapPending){
    if(isBack){eat(e);if(e.type==='keydown'&&!repeat){inputLatch.back=Date.now();cancelZap();}return;}
    if([38,40,33,34,1011,1012,166,167].indexOf(k)>=0){eat(e);return;}
    if(e.type==='keydown'){cancelZap();}
    return;
  }
  if (!open) {
    if(!w.bNavOpened&&liveSession()&&!blockedZap()&&(k===38||k===40||k===166||k===167)){eat(e);if(e.type==='keydown'&&!repeat)stepLive(k===38||k===166?1:-1,false);return;}
    // Back at the player belongs to the existing exit handler, never reopen a catalog.
    if(e.type==='keydown' && w.bNavOpened && w.bGroupsOpened && groupReturn &&
       !(w.SakaDeviceKeyboard && w.SakaDeviceKeyboard.active()) && !w.bModalOpened && !w.bConfirmBoxOpened && !w.bSettingsOpened && !w.bChannelSettingsOpened){
      if(k===39){eat(e);if(!repeat){inputLatch.right=Date.now();returnFromGroups();}return;}
      if(isBack){eat(e);if(!repeat){inputLatch.back=Date.now();groupReturn=null;closeMenuByBack();}return;}
    }
    return;
  }
  if (w.SakaDeviceKeyboard && w.SakaDeviceKeyboard.active()) return;
  if (e.type!=='keydown') { eat(e); return; }
  if (isBack || ok) {
    eat(e); if (repeat) return; inputLatch[command]=Date.now(); restoreCard=false;pendingFocusKey="";
    if (choicePanel && !dialog) {
      if (isBack) closeMenuByBack();
      else useChoice(view.index||0);
    } else if (isBack) closeMenuByBack();
    else {
      var target=d.activeElement, region=dialog?sheet:root;
      if (!target || !region.contains(target) || !target.hasAttribute('data-rk-key')) { focus(preferredNode()); return; }
      if (target.tagName==='INPUT') {if(w.SakaDeviceKeyboard)w.SakaDeviceKeyboard.open(target);else if(target.form)target.form.dispatchEvent(new Event('submit',{cancelable:true}));}
      else target.click();
    }
    return;
  }
  if ([9,33,34,35,36,37,38,39,40,1011,1012].indexOf(k)>=0) {
    eat(e); restoreCard=false;pendingFocusKey="";
    if (choicePanel && !dialog) {
      if (k===37 || k===39) { if (repeat) return; inputLatch[command]=Date.now(); }
      panelKey(k,e.shiftKey);
    }
    else moveFocus(k,e.shiftKey);
    return;
  }
  if ((k===1007 || k===77) && !dialog && groupsLoaded() && !tvMode()) {
    eat(e); if (!repeat) { if (view.type==='settings') back(); else push(make('settings',view.tab)); } return;
  }
  if ((k===1001 || k===403) && !dialog && groupsLoaded()) {
    eat(e); if (!repeat && view.type !== 'search') {focus(keyed('query'));} return;
  }
  // Allow normal text editing only inside the catalog search field.
  if (d.activeElement && d.activeElement.tagName==='INPUT') e.stopImmediatePropagation(); else eat(e);
}
['keydown','keypress','keyup'].forEach(function (type) { w.addEventListener(type,route,true); });
function resizeCatalog(){
  if(resizeFrame)return;
  resizeFrame=(w.requestAnimationFrame||function(fn){return w.setTimeout(fn,16);})(function(){
    resizeFrame=0;
    var portrait=phoneDock(),becamePortrait=portrait&&!lastPhonePortrait;lastPhonePortrait=portrait;
    if(zapPending)return;
    if(!portrait&&autoLiveDock&&open&&!dialog){closeChoicesToPlayer();return;}
    if (choicePanel && !open && !portrait) removeChoicePanel();
    if (!open) {
      if(becamePortrait&&reopenPlugin&&returnStream&&returnStream.live&&isLiveList(returnStream.view)&&sameStream()&&enabledGroup(plugin.id)&&!w.bGroupsOpened&&!w.bChannelSettingsOpened&&!w.bSettingsOpened&&!w.bModalOpened&&!w.bConfirmBoxOpened&&!d.body.classList.contains('st-menu-open')&&!d.body.classList.contains('st-search-open')&&!d.body.classList.contains('spt-live-search')){openPlayingList();autoLiveDock=true;}
      return;
    }
    if (choicePanel && !dialog) { selectChoice(view.index,true); return; }
    rows=null; columns(); scheduleLayout();
    if (root.contains(d.activeElement)) reveal(d.activeElement);
  });
}
w.addEventListener('resize',resizeCatalog);
w.addEventListener('resize',function(){if(!phoneDock())hidePortraitLiveInfo();fitPluginCover();});
w.addEventListener('pagehide',function(){hidePluginCover();hidePortraitLiveInfo();});
w.addEventListener('orientationchange',resizeCatalog);
w.addEventListener('blur',function(){inputLatch={};});
function isLiveList(v){return !!v&&(v.type==='tv'||((v.type==='list'||v.type==='search'||v.type==='home')&&Array.isArray(v.results)&&v.results.length>0));}
function liveCatalog(from,parents,item){
  var current=from, path=parents.slice();
  while(!isLiveList(current)&&path.length)current=path.pop();
  // A home shelf is not a channel list: retain only the shelf's own page.
  if(!isLiveList(current)&&from){
    var meta=from.liveOrigin||current.liveOrigin||{};var sec=from.section||meta.section,origin=from.origin||meta.origin;
    if(!sec&&origin&&origin.args)sec=sections.filter(function(x){return x.index===origin.args.section;})[0];
    if(sec&&origin){var cached=pages.filter(function(x){return x.key===cacheTag(origin.path,origin.args);})[0];if(cached){
      current=listView(sec,'live');current.results=[{items:cached.value.items.filter(function(x){return visibleCatalogItem(x,sec);}),origin:origin}];current.lastPage=Number(origin.args.page)||1;current.more=!!cached.value.more;path=[];
    }}
  }
  if(isLiveList(current)&&current.type==='home'&&current.section){var list=listView(current.section,'live');list.results=current.results;list.lastPage=current.lastPage;list.more=current.more;list.y=current.y;current=list;}
  if(isLiveList(current)&&current.type!=='tv'){
    var n=0,found=-1;
    current.results.forEach(function(r){r.items.forEach(function(x){if(found<0&&(x===item||x.id===item.id&&x.title===item.title))found=n;n++;});});
    if(found>=0)current.key='item-'+found;
  }
  return {view:isLiveList(current)?current:from,trail:isLiveList(current)?path:parents};
}
function liveRows(v){
  if(!v)return [];
  if(v.type==='tv'){
    var q=fold(v.query||''),a=(v.channels||[]).filter(function(x){return !q||fold(x.item.title||x.item.name).indexOf(q)>=0;});
    if(tvOrder.length)a.sort(function(a,b){var ar=tvRanks[fold(a.item.title||a.item.name)],br=tvRanks[fold(b.item.title||b.item.name)];return (ar===undefined?Infinity:ar)-(br===undefined?Infinity:br)||a.index-b.index;});
    return a.map(function(e){return {key:'tv-channel-'+e.index,item:e.item,entry:e};});
  }
  var rows=[],i=0,q=clownMode()?fold(v.draft||'').trim():'';
  (v.results||[]).forEach(function(r){r.items.forEach(function(item){var key='item-'+i++;if(isLive(item,v.section)&&(!q||fold(item.title||item.name).indexOf(q)>=0))rows.push({key:key,item:item,section:v.section,origin:r.origin});});});
  return rows;
}
function liveSession(){return !!(returnStream&&returnStream.live&&sameStream());}
function blockedZap(){return w.bGroupsOpened||w.bChannelSettingsOpened||w.bSettingsOpened||w.bModalOpened||w.bConfirmBoxOpened||w.bControlsOpened||w.bEpgOpened||w.bEpgOverviewOpened||w.bSearchFocused||w.bGuideOpened||w.bChannelEditModeActive||(w.SakaDeviceKeyboard&&w.SakaDeviceKeyboard.active())||(w.SakaMultiView&&w.SakaMultiView.isActive());}
function cancelZap(){
  if(!zapPending)return;
  var old=zapPending;zapPending=null;cancelViewWork();closeSheet();open=false;root.hidden=true;view=old.view;view.key=old.key;trail=old.trail;configureRemote();
}
function revealZap(){
  if(!zapPending)return;
  zapPending=null;enterLayer();display(view);
}
function stepLive(dir,fromVideo){
  if(!liveSession())return false;
  if(zapPending||blockedZap()||!enabledGroup(plugin.id))return true;
  if(open&&(!fromVideo||!phoneDock()||dialog||view!==returnStream.view))return true;
  if(!open&&w.bNavOpened)return true;
  var v=returnStream.view;
  if(!isLiveList(v))return true; // Never fall through to an unrelated IPTV playlist.
  if(clownList(v)&&!clownSections().some(function(s){return s.index===v.section.index;}))return true;
  var candidates=liveRows(v),at=candidates.findIndex(function(x){return x.key===returnStream.key&&x.item.id===returnStream.item.id;});
  if(at<0)at=candidates.findIndex(function(x){return x.item.id===returnStream.item.id&&x.item.title===returnStream.item.title;});
  if(at<0||candidates.length<2)return true;
  var next=candidates[(at+dir+candidates.length)%candidates.length];
  if(!open){mount();view=v;trail=returnStream.trail.slice();zapPending={view:v,key:returnStream.key||v.key,trail:trail.slice()};open=true;root.hidden=true;}
  v.key=next.key;
  if(next.entry)openTVChannel(next.entry);else openItem(next.item,next.section,next.origin,true);
  return true;
}
function installLiveNavigation(){
  [['channelUp',1],['channelDown',-1]].forEach(function(pair){var old=w[pair[0]];if(typeof old!=='function'||old.sakaPluginZap)return;var wrapped=function(){if(stepLive(pair[1],false))return;return old.apply(this,arguments);};wrapped.sakaPluginZap=true;w[pair[0]]=wrapped;});
}
function onLiveTouchStart(e){
  liveTouch=null;if(!phoneDock()||!liveSession()||blockedZap()||e.touches.length!==1||dialog||zapPending)return;
  var player=d.getElementById('player'),p=e.touches[0];if(!player||!e.target||!player.contains(e.target)||e.target.closest&&e.target.closest('button,input,select,a,[role=button]'))return;
  liveTouch={id:p.identifier,x:p.clientX,y:p.clientY,time:Date.now()};
}
function onLiveTouchEnd(e){
  var t=liveTouch;liveTouch=null;if(!t||!phoneDock()||Date.now()-t.time>1200||!e.changedTouches)return;
  var p=Array.prototype.find.call(e.changedTouches,function(x){return x.identifier===t.id;});if(!p)return;
  var dx=p.clientX-t.x,dy=p.clientY-t.y;if(Math.abs(dy)<55||Math.abs(dy)<Math.abs(dx)*1.6)return;
  if(stepLive(dy<0?1:-1,true)){eat(e);suppressClickUntil=Date.now()+350;}
}
// Host's landscape touch handler already calls channelUp/channelDown. Add only portrait video gestures.
w.addEventListener('touchstart',onLiveTouchStart,{capture:true,passive:true});
w.addEventListener('touchend',onLiveTouchEnd,{capture:true,passive:false});
w.addEventListener('touchcancel',function(){liveTouch=null;},{capture:true,passive:true});
w.addEventListener('click',function(e){var player=d.getElementById('player');if(!player||!player.contains(e.target))return;if(e.detail&&Date.now()<suppressClickUntil&&liveSession()){eat(e);return;}if(phoneDock()&&pluginLiveInfo()&&!zapPending&&!dialog&&!blockedZap()&&(!open||liveSession()&&view===returnStream.view)&&!(e.target.closest&&e.target.closest('button,input,select,a,[role=button]'))){showPortraitLiveInfo();eat(e);}},true);
function bootstrap() { installLiveInfoHooks();installLiveNavigation();if (w.SakaEmbeddedNative && !nativeKey) w.SakaEmbeddedNative.bootstrap(); }
w.SakaRekTV = {
  syncRows:syncRows, groupRowId:groupRowId, open:begin, openPlayingList:openPlayingList,
  liveInfo:pluginLiveInfo, showPortraitLiveInfo:showPortraitLiveInfo,
  menuOpen:function(){return open||!!(w.bNavOpened&&w.bGroupsOpened&&groupReturn);},
  closeByBack:function(){if(!open&&!groupReturn)return false;groupReturn=null;closeMenuByBack();return true;},
  forgetBrowse:function(){reopenPlugin=false;browseMemory=null;groupReturn=null;if(open)leaveLayer(true);},
  returnFromGroups:returnFromGroups,
  browsingGroup:function(){return reopenPlugin&&plugin?plugin.id:null;},
  inChannelList:function () { return !!choicePanel; },
  listActive:function () { return open && (choiceView(view)||tvMode()); },
  restoreTVList:function(){return !open&&reopenPlugin&&tvMode()&&sameStream()&&enabledGroup(TV_ID)&&openPlayingList();},
  attachList:attachChoicePanel, panelBack:panelBack,
  leaveList:function () {
    if(open){if(w.bGroupsOpened&&plugin&&view){snap();groupReturn={id:plugin.id,view:view,trail:trail.slice()};}leaveLayer(true);}
    else if(choicePanel)removeChoicePanel();
    if(!w.bNavOpened)groupReturn=null;
  },
  ready:function (key) { nativeKey=key; refresh(); },
  reply:function (key,id,json) {
    if (key!==nativeKey) return;
    var r; try { r=JSON.parse(json); } catch (ignore) { r={error:'Motor yanıtı okunamadı.'}; }
    finish(id,r && typeof r === 'object' ? r : {error:'Motor geçerli bir sonuç göndermedi.'});
  }
};
if (d.readyState==='loading') d.addEventListener('DOMContentLoaded',bootstrap); else bootstrap();
w.setInterval(function () { if(d.hidden)return; if (!nativeKey) bootstrap(); else if (Date.now()-panelTime>=60000) refresh();if(Date.now()-presentationTime>=60000)loadPanelPresentation(); },15000);
d.addEventListener('visibilitychange',function () { if (!d.hidden && Date.now()-panelTime>=60000) refresh(); });
})(window,document);
