(function(){'use strict';
const BASE='https://meya190123.github.io/pantry-updates/', VERSION='1.4.0', NATIVE_MIN=13000;
const $=id=>document.getElementById(id);
const cap=window.Capacitor;
if(!cap||!cap.isNativePlatform?.())return;
const panel=$('otaPanel'), check=$('otaCheck'), install=$('otaInstall'), reset=$('otaReset'), auto=$('otaAuto'), wifi=$('otaWifi');
panel.hidden=false;
const msg=t=>{$('otaStatus').textContent=t;};
let live,network,latest=null,busy=false,ready=false;
function plugin(n){return cap.Plugins?.[n]||cap.registerPlugin?.(n)}
function compare(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]-y[i]}return 0}
function prefs(k,def){try{return localStorage.getItem(k)===null?def:localStorage.getItem(k)==='1'}catch{return def}}
function save(k,v){try{localStorage.setItem(k,v?'1':'0')}catch{}}
auto.checked=prefs('pantry-ota-auto',true);wifi.checked=prefs('pantry-ota-wifi',false);auto.onchange=()=>{save('pantry-ota-auto',auto.checked);if(auto.checked)void autoCheck();};wifi.onchange=()=>save('pantry-ota-wifi',wifi.checked);
$('otaVersion').textContent='v'+VERSION;
function lock(v){busy=v;check.disabled=v||!ready;install.disabled=v||!ready;reset.disabled=v||!ready;}
function valid(m){return m&&m.schema===1&&typeof m.version==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(m.version)&&m.minNative===NATIVE_MIN&&typeof m.checksum==='string'&&/^[0-9a-f]{64}$/.test(m.checksum)&&typeof m.signature==='string'&&/^[A-Za-z0-9+/]{100,1500}={0,2}$/.test(m.signature)&&m.bundleId==='pantry-'+m.version+'-'+m.checksum.slice(0,12)&&m.file===m.bundleId+'.zip'&&typeof m.notes==='string'&&m.notes.length<=2000;}
async function fetchManifest(){const url=BASE+'latest.json?t='+Date.now();const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);try{const r=await fetch(url,{cache:'no-store',signal:controller.signal,credentials:'omit'});if(r.status===404)throw Error('아직 업데이트 파일이 서버에 없습니다.');if(!r.ok)throw Error('서버 연결 오류 ('+r.status+')');const text=await r.text();if(text.length>10000)throw Error('업데이트 정보가 너무 커요.');return JSON.parse(text);}finally{clearTimeout(timer)}}
function checkHour(){return Math.floor((Date.now()+9*3600000)/3600000)}
async function doCheck(){if(busy||!ready)return;try{localStorage.setItem('pantry-ota-check-hour',String(checkHour()));}catch{}lastCheckHour=checkHour();lock(true);latest=null;install.hidden=true;$('otaLatest').textContent='확인 중';$('otaNotes').textContent='';msg('새 버전 확인 중…');try{const m=await fetchManifest();if(!valid(m))throw Error('호환되지 않거나 올바르지 않은 업데이트 정보입니다.');$('otaLatest').textContent='v'+m.version;if(compare(m.version,VERSION)<=0){msg('현재 최신 버전입니다.');return}const vc=Number((await live.getVersionCode()).versionCode);if(vc<m.minNative)throw Error('이번 버전은 새 APK 설치가 필요해요.');if((await live.getBlockedBundles()).bundleIds.includes(m.bundleId))throw Error('이 버전은 시작 오류로 차단되었어요. 다음 버전을 기다려 주세요.');latest=m;$('otaNotes').textContent=m.notes;install.hidden=false;msg('새 버전을 설치할 수 있습니다.');}catch(e){$('otaLatest').textContent='확인 실패';msg(e?.message||'업데이트 확인 실패');}finally{lock(false)}}
let lastCheckHour=-1,autoChecking=false,autoTimer;
try{lastCheckHour=Number(localStorage.getItem('pantry-ota-check-hour')??-1)}catch{}
async function autoCheck(){
 if(!ready||busy||autoChecking||!auto.checked||document.hidden||navigator.onLine===false||lastCheckHour>=checkHour())return;
 autoChecking=true;
 try{
  if(wifi.checked){if(!network)return;const n=await network.getStatus();if(!n.connected||n.connectionType!=='wifi')return;}
  if(auto.checked&&!document.hidden&&!busy&&lastCheckHour<checkHour())await doCheck();
 }catch{}finally{autoChecking=false;}
}
function scheduleAuto(){clearTimeout(autoTimer);autoTimer=setTimeout(()=>{scheduleAuto();void autoCheck()},3600000-Date.now()%3600000);}
window.addEventListener('online',()=>{void autoCheck()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){scheduleAuto();void autoCheck()}});
setInterval(()=>{void autoCheck()},30000);

check.onclick=doCheck;
install.onclick=async()=>{if(busy||!ready||!latest)return;const m=latest;if(!confirm('v'+m.version+' 업데이트를 적용하고 앱을 다시 시작할까요? 재료와 설정은 그대로 유지됩니다.'))return;lock(true);let progressListener;try{await window.PantryCloud.accountFlush();if(wifi.checked){if(!network)throw Error('Wi-Fi 상태를 확인할 수 없습니다. Wi-Fi 전용 설정을 확인해 주세요.');const n=await network.getStatus();if(!n.connected||n.connectionType!=='wifi')throw Error('Wi-Fi에 연결한 후 다시 시도해 주세요.');}if((await live.getBlockedBundles()).bundleIds.includes(m.bundleId))throw Error('시작 오류로 차단된 버전입니다.');msg('서명된 업데이트 파일을 다운로드 중…');const current=(await live.getCurrentBundle()).bundleId;const downloaded=(await live.getDownloadedBundles()).bundleIds;if(downloaded.includes(m.bundleId)&&current!==m.bundleId){await live.deleteBundle({bundleId:m.bundleId});}if(current!==m.bundleId){try{progressListener=await live.addListener('downloadBundleProgress',e=>{if(e.bundleId===m.bundleId&&Number.isFinite(e.progress))msg('업데이트 다운로드 · '+Math.round(e.progress*100)+'%');});}catch{}await live.downloadBundle({bundleId:m.bundleId,url:BASE+m.file,checksum:m.checksum,signature:m.signature,artifactType:'zip'});}msg('검증 완료. 앱을 다시 시작합니다.');await live.setNextBundle({bundleId:m.bundleId});await live.reload();}catch(e){msg('업데이트 실패: '+(e?.message||e));lock(false)}finally{if(progressListener)await progressListener.remove().catch(()=>{});}};
reset.onclick=async()=>{if(busy||!ready||!confirm('APK에 포함된 기본 버전으로 돌아갈까요? 식재료 데이터와 설정은 지우지 않습니다.'))return;lock(true);try{await window.PantryCloud.accountFlush();await live.reset();await live.reload();}catch(e){msg('복구 실패: '+(e?.message||e));lock(false)}};
(async()=>{lock(false);try{if(!window.__pantryReady)throw Error('기본 앱 초기화 실패');if(cap.isPluginAvailable&&!cap.isPluginAvailable('LiveUpdate'))throw Error('온라인 업데이트용 APK가 필요해요.');live=plugin('LiveUpdate');if(!live)throw Error('업데이트 모듈을 찾지 못했어요.');if(!cap.isPluginAvailable||cap.isPluginAvailable('Network'))network=plugin('Network');const result=await live.ready();ready=true;lock(false);msg(result.rollback?'시작 오류가 발생해 기본 버전으로 복구했습니다.':'업데이트 확인을 눌러 주세요.');if(!result.rollback){scheduleAuto();void autoCheck();}}catch(e){msg('업데이트 모듈: '+(e?.message||e));lock(false)}})();
})();
