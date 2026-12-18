'use strict';
// Native bridge is optional: a missing or broken plugin must never prevent inventory startup.
function isNativeApp(){try{const c=window.Capacitor;return !!window.androidBridge|| (typeof c?.isNativePlatform==='function'&&c.isNativePlatform()===true)|| (typeof c?.getPlatform==='function'&&c.getPlatform()==='android');}catch(e){return !!window.androidBridge;}}
const nativeApp=isNativeApp();
if(nativeApp)document.documentElement.classList.add('native-app');
function getNativeBridge(){try{const c=window.Capacitor;if(c?.Plugins?.PantryNative)return c.Plugins.PantryNative;if(typeof c?.registerPlugin==='function')return c.registerPlugin('PantryNative');}catch(e){console.warn('Pantry native plugin unavailable',e);}return null;}

const $=id=>document.getElementById(id), levels=['소진','얼마 안 남음','보통','넉넉함','가득'];
const cats=['곡류·면류','육류','수산물','채소·버섯','과일','유제품·달걀','조미료·향신료','소스·오일','가루·베이킹','통조림·건조식품','가공식품·완제품','육수·국물','음료·주류','기타'], places=['냉장실','냉동실','실온','팬트리','기타'];
const fresh=()=>({version:1,items:[],shopping:[],categories:[...cats],places:[...places]});
let state=fresh();
const id=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(v,d=0)=>Number.isFinite(Number(v))?Math.max(0,Number(v)):d;
const today=()=>{let d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const norm=s=>String(s).trim().replace(/\s+/g,'').toLowerCase();
function validate(s){if(!s||s.version!==1||!Array.isArray(s.items)||!Array.isArray(s.shopping)||!Array.isArray(s.categories)||!Array.isArray(s.places))throw Error('지원하지 않는 백업');const names=a=>[...new Set(a.filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()))];let categories=names(s.categories),pl=names(s.places);if(!categories.length||!pl.length)throw Error('분류 또는 장소 없음');let ids=new Set();let items=s.items.map(i=>{if(!i||typeof i.name!=='string'||!i.name.trim()||!['count','weight','level'].includes(i.kind)||typeof i.id!=='string'||ids.has(i.id))throw Error('재료 데이터 오류');ids.add(i.id);if(!categories.includes(i.category)||!pl.includes(i.place))throw Error('분류 오류');return {id:i.id,name:i.name.trim(),category:i.category,place:i.place,kind:i.kind,quantity:num(i.quantity),unit:String(i.unit||'개'),level:Math.min(4,Math.round(num(i.level))),spare:Math.floor(num(i.spare)),expiry:String(i.expiry||''),opened:String(i.opened||''),memo:String(i.memo||''),staple:!!i.staple,threshold:num(i.threshold,1)};});let shopIds=new Set();let shopping=s.shopping.map(i=>{if(!i||typeof i.id!=='string'||shopIds.has(i.id)||typeof i.name!=='string'||!i.name.trim())throw Error('장보기 데이터 오류');shopIds.add(i.id);return {id:i.id,name:i.name.trim(),itemId:ids.has(i.itemId)?i.itemId:null,checked:!!i.checked};});return {version:1,items,shopping,categories,places:pl};}
let toastTimer;function toast(s){$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3000)}
function save(){try{if(!window.PantryCloud.changed({state,corrections:[...learnedNames].slice(-500)}))throw Error('저장 실패');return true}catch(e){toast('저장 실패: 로그인 상태 또는 저장 공간을 확인하세요.');return false}}
function commit(msg){let ok=save();render();if(msg&&ok)toast(msg)}
const empty=i=>i.kind==='level'?i.level===0&&i.spare===0:i.quantity===0;
const low=i=>i.kind==='level'?i.level<=1&&i.spare===0:i.quantity<=i.threshold;
const expiry=i=>i.expiry&&i.expiry<=(()=>{let d=new Date();d.setDate(d.getDate()+7);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`})();
const amount=i=>i.kind==='level'?levels[i.level]+(i.spare?` / 여분 ${i.spare}개`:''):`${i.quantity}${i.unit}`;
function options(arr,all=false,label='전체'){return (all?`<option value="all">${label}</option>`:'')+arr.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('')}
function refreshSelect(el,arr,all,label){let v=el.value;el.innerHTML=options(arr,all,label);if([...el.options].some(o=>o.value===v))el.value=v;}
function render(){$('startPanel').hidden=!!state.items.length;for(let [x,arr,l] of [['categoryFilter',state.categories,'전체 분류'],['placeFilter',state.places,'전체 장소'],['outCategory',state.categories,'전체 분류'],['outPlace',state.places,'전체 장소']])refreshSelect($(x),arr,true,l);renderInventory();renderShop();renderLists();}
let groupPrefs=new Map(), filteredPrefs=new Map(), filterSignature="", filteringGroups=false;
try{groupPrefs=new Map(JSON.parse(localStorage.getItem('my-pantry-groups-v1')||'[]'))}catch{}
function rememberGroups(){try{localStorage.setItem('my-pantry-groups-v1',JSON.stringify([...groupPrefs]))}catch{}}
function renderInventory(){let all=state.items;let stat=[['전체 재료',all.length,'all'],['부족',all.filter(i=>low(i)&&!empty(i)).length,'low'],['소진',all.filter(empty).length,'empty'],['기한 임박·경과',all.filter(expiry).length,'expiry']];$('stats').innerHTML=stat.map(([n,v,f],j)=>`<button class="stat ${j?'warn':''}" data-status="${f}"><span>${n}</span><strong>${v}</strong></button>`).join('');let q=norm($('search').value),cat=$('categoryFilter').value,pl=$('placeFilter').value,st=$('statusFilter').value;let list=all.filter(i=>(!q||norm(i.name).includes(q))&&(cat==='all'||i.category===cat)&&(pl==='all'||i.place===pl)&&(st==='all'||st==='low'&&low(i)&&!empty(i)||st==='empty'&&empty(i)||st==='expiry'&&expiry(i)));$('groupbar').hidden=!list.length;let filtering=!!q||cat!=='all'||pl!=='all'||st!=='all';let signature=JSON.stringify([q,cat,pl,st]);if(signature!==filterSignature){filteredPrefs.clear();filterSignature=signature}filteringGroups=filtering;$('items').innerHTML=list.length?state.categories.map(c=>{let group=list.filter(i=>i.category===c).sort((a,b)=>a.name.localeCompare(b.name,'ko'));return group.length?`<details class="category-group" data-category="${esc(c)}" ${(filtering?filteredPrefs.get(c)!==false:groupPrefs.get(c)===true)?'open':''}><summary><span class="chevron" aria-hidden="true"></span><strong>${esc(c)}</strong><span class="group-count">${group.length}개</span>${group.some(low)?`<span class="group-low">부족·소진 ${group.filter(low).length}</span>`:''}</summary><div class="group-items">${group.map(itemHTML).join('')}</div></details>`:''}).join(''):`<div class="blank">${all.length?'검색 조건에 맞는 식재료가 없습니다.':'등록된 식재료가 없습니다.'}</div>`;}
function itemHTML(i){let cls=empty(i)?'empty':low(i)?'low':'';return `<article class="item" data-id="${esc(i.id)}"><div><strong>${esc(i.name)}</strong><div class="meta">${esc(i.place)}${i.expiry?' · 기한 '+esc(i.expiry):''}${i.opened?' · 개봉 '+esc(i.opened):''}${i.memo?' · '+esc(i.memo):''}</div></div>${i.kind==='level'?`<div class="levelcontrol"><div class="levelhead"><b class="${cls}">${levels[i.level]}</b><span class="muted">여분 ${i.spare}개</span></div><input aria-label="${esc(i.name)} 잔량" data-level type="range" min="0" max="4" value="${i.level}"></div>`:`<div class="controls"><button data-delta="-1" aria-label="${esc(i.name)} 차감">−</button><span class="amount ${cls}">${esc(amount(i))}</span><button data-delta="1" aria-label="${esc(i.name)} 추가">＋</button></div>`}<div class="itembuttons"><button data-edit>수정</button><button data-shop>장보기</button></div></article>`}
function renderShop(){let list=state.shopping;$('shopCount').textContent=`${list.filter(i=>i.checked).length} / ${list.length}`;$('shopItems').innerHTML=list.length?list.map(i=>`<div class="shoprow ${i.checked?'done':''}" data-sid="${esc(i.id)}"><input type="checkbox" aria-label="${esc(i.name)} 구매" ${i.checked?'checked':''}><div class="grow"><strong>${esc(i.name)}</strong></div><button data-remove>삭제</button></div>`).join(''):'<p class="muted">구매 목록이 비어 있습니다.</p>';$('suggestions').innerHTML=state.items.filter(i=>i.staple&&low(i)&&!list.some(s=>s.itemId===i.id||norm(s.name)===norm(i.name))).map(i=>`<div class="shoprow" data-id="${esc(i.id)}"><div class="grow"><strong>${esc(i.name)}</strong><div class="meta">${esc(amount(i))} · ${esc(i.place)}</div></div><button data-suggest>＋ 담기</button></div>`).join('')||'<p class="muted">부족한 식재료가 없습니다.</p>';$('completeShop').disabled=!list.some(i=>i.checked)}
function renderLists(){for(let [target,field] of [['catList','categories'],['placeList','places']])$(target).innerHTML=state[field].map(v=>`<span class="chip">${esc(v)} <button data-list="${field}" data-value="${esc(v)}" aria-label="${esc(v)} 수정">✎</button><button data-delete-list="${field}" data-value="${esc(v)}" aria-label="${esc(v)} 삭제">×</button></span>`).join('');}
function tab(t){if(t==='settings'&&$('settings').hidden)document.querySelectorAll('#settings details[open]').forEach(d=>d.open=false);for(let x of ['inventory','shopping','settings'])$(x).hidden=x!==t;document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===t));window.scrollTo(0,0)}
// Settings sections are independent. tab() resets them on re-entry.
document.querySelector('nav').onclick=e=>{let b=e.target.closest('[data-tab]');if(b)tab(b.dataset.tab)};
for(let x of ['search','categoryFilter','placeFilter','statusFilter'])$(x).addEventListener('input',renderInventory);
$('stats').onclick=e=>{let b=e.target.closest('[data-status]');if(b){$('statusFilter').value=b.dataset.status;renderInventory()}};
$('items').addEventListener('input',e=>{if(e.target.matches('[data-level]')){let i=state.items.find(i=>i.id===e.target.closest('[data-id]').dataset.id);i.level=+e.target.value;let b=e.target.parentElement.querySelector('b');b.textContent=levels[i.level];b.className=empty(i)?'empty':low(i)?'low':'';save()}});
$('items').addEventListener('change',e=>{if(e.target.matches('[data-level]'))render()});
$('expandAll').onclick=()=>{document.querySelectorAll('.category-group').forEach(d=>{d.open=true;(filteringGroups?filteredPrefs:groupPrefs).set(d.dataset.category,true)});rememberGroups()};
$('collapseAll').onclick=()=>{document.querySelectorAll('.category-group').forEach(d=>{d.open=false;(filteringGroups?filteredPrefs:groupPrefs).set(d.dataset.category,false)});rememberGroups()};
$('items').addEventListener('click',e=>{let summary=e.target.closest('summary');if(!summary)return;let d=summary.parentElement;(filteringGroups?filteredPrefs:groupPrefs).set(d.dataset.category,!d.open);rememberGroups()});
$('items').onclick=e=>{let b=e.target.closest('button'),row=e.target.closest('[data-id]');if(!b||!row)return;let i=state.items.find(i=>i.id===row.dataset.id);if(b.hasAttribute('data-edit'))openEdit(i);else if(b.hasAttribute('data-shop'))addShop(i.name,i.id);else if(b.dataset.delta){let step=['kg','L'].includes(i.unit)?.1:['g','ml'].includes(i.unit)?100:1;i.quantity=Math.max(0,Math.round((i.quantity+step*+b.dataset.delta)*1000)/1000);commit()}};
// Local ingredient reference library. No network lookup or account inventory is created by browsing it.
const catalog=new Map();
function addCatalog(category,place,kind,unit,names,staple=false){
 for(const name of names.split('|').map(x=>x.trim()).filter(Boolean)){
  const entry={name,category,place,kind,unit,staple};catalog.set(norm(name),entry);
 }
}
const C=addCatalog;
C('조미료·향신료','실온','level','개','소금|천일염|꽃소금|맛소금|굵은소금|허브솔트|설탕|흑설탕|황설탕|후추|통후추|흑후추|백후추|고춧가루|고운 고춧가루|굵은 고춧가루|미원|다시다|소고기다시다|멸치다시다|참깨|깨|볶은깨|통깨|들깨가루|알룰로스|알룰로스(가루형)|스테비아|카레가루|강황가루|파슬리|바질|오레가노|로즈마리|타임|월계수잎|시나몬|큐민|케이준|마늘가루|양파가루|파프리카가루|산초|팔각|정향|감자탕 양념|시즈닝',true);
C('소스·오일','실온','level','개','식용유|콩기름|카놀라유|올리브오일|올리브유|엑스트라버진 올리브오일|포도씨유|해바라기유|현미유|아보카도오일|참기름|식초|현미식초|사과식초|양조식초|애플 사이다 비니거|발사믹|발사믹식초|간장|국간장|진간장|양조간장|튀김용간장|맛술|미림|물엿|올리고당|알룰로스(액상형)|꿀|메이플시럽|조청|참치액|멸치액젓|까나리액젓|피시소스|라유',true);
C('소스·오일','냉장실','level','개','들기름|굴소스|고추장|된장|미소된장|쌈장|초고추장|마요네즈|케첩|머스타드|홀그레인머스타드|허니머스타드|쯔유|국시장국|데리야끼소스|돈가스소스|돈까스소스|바베큐소스|스위트칠리소스|칠리소스|스리라차|스리라차마요|불닭마요|치폴레소스|알리올리|와사비|와사비고추장소스|양념치킨소스|양파절임소스|흑임자드레싱|큐피 참깨드레싱|참깨드레싱|오리엔탈드레싱|발사믹드레싱|샐러드드레싱|땅콩버터|쫄면장|비빔장|레몬즙|폰즈|타바스코|핫소스|우스터소스|샤브샤브소스|파스타소스|토마토소스|크림소스|로제소스|페스토|딸기잼|잼|유자청|매실청|레몬청|생강청|오미자청|라드|연두|발사믹크림',true);
C('육수·국물','실온','level','개','육수코인|코인육수|육수코인(사골)|육수코인(멸치,디포리)|육수코인(다시마,표고)|치킨스톡|비프스톡|다시팩|멸치육수팩|사골분말|국물용 멸치|우동건더기 후레이크|가쓰오부시',true);
C('육수·국물','실온','count','팩','사골육수|곰탕육수|멸치육수|다시마육수|채소육수|육수|곰탕|설렁탕|육개장');
C('육수·국물','냉동실','count','팩','냉동육수|사골육수(냉동)|멸치육수(냉동)|해물육수(냉동)');
C('가루·베이킹','실온','level','개','밀가루|박력분|중력분|강력분|부침가루|튀김가루|감자전분|옥수수전분|전분|찹쌀가루|쌀가루|콩가루|빵가루|베이킹파우더|베이킹소다|코코아가루|아몬드가루|슈가파우더|드라이이스트|핫케이크가루|미숫가루|타피오카전분',true);
C('곡류·면류','실온','level','개','쌀|백미|현미|찹쌀|흑미|잡곡|보리|귀리|오트밀|퀴노아|렌틸콩|병아리콩|검은콩|백태|팥|녹두|시리얼|그래놀라|콘푸로스트|파스타|스파게티|파스타(엔젤헤어)|엔젤헤어|푸실리|펜네|마카로니|링귀니|페투치네|소면|중면|당면|넓적당면|납작당면|메밀면|마른국수|쌀국수면|라이스페이퍼|누룽지',true);
C('곡류·면류','실온','count','개','라면|컵라면|신라면|진라면|열라면|마늘열라면|로제열라면|짜슐랭|짜파게티|치즈볶이|불닭볶음면|까르보불닭|너구리|안성탕면|삼양라면|참깨라면|비빔면|진짬뽕|육개장사발면|왕뚜껑|쫄병스낵|즉석밥|즉석밥(보리밥)|햇반|즉석죽|오트밀컵');
C('곡류·면류','냉장실','count','인분','우동면|생면|쫄면|냉면|칼국수|수제비|중화면|두부면|생파스타|떡국떡|떡볶이떡|또띠아');
C('곡류·면류','냉동실','count','인분','우동면(냉동)|중화면(냉동)|쫄면(냉동)|보리밥(냉동)|밥(냉동)|냉동밥|냉동볶음밥');
C('육류','냉동실','count','팩','소고기|쇠고기|돼지고기|삼겹살|목살|앞다리살|뒷다리살|등심|안심|차돌박이|우삼겹|불고기|돼지갈비|소갈비|갈비살|항정살|가브리살|꽃등심|부채살|사태|양지|안창살|육전용 소고기|닭고기|닭가슴살|닭다리살|닭다리|닭날개|닭봉|닭안심|닭발|다짐육|다진고기|다진 돼지고기|다진 소고기|오리고기|훈제오리|양고기|곱창|대창|막창');
C('수산물','냉동실','count','팩','고등어|연어|생선|새우|냉동새우|탈각새우|오징어|조개|바지락|홍합|가리비|관자|낙지|주꾸미|쭈꾸미|문어|명태|동태|대구|갈치|꽁치|가자미|전복|꽃게|게|해물모둠|해물믹스|굴|장어|참치회|날치알|명란|코다리');
C('수산물','냉동실','count','팩','고등어구이(냉동)|삼치구이(냉동)|연어구이(냉동)|고등어구이|삼치구이|연어구이|생선구이|손질고등어');
C('채소·버섯','냉장실','count','개','대파|파|쪽파|파프리카|당근|양배추|배추|알배추|상추|양상추|고추|청양고추|오이|버섯|팽이버섯|새송이버섯|느타리버섯|표고버섯|양송이버섯|만가닥버섯|목이버섯|마늘|애호박|호박|단호박|브로콜리|토마토|무|생강|가지|피망|셀러리|샐러리|아스파라거스|연근|우엉|비트|주키니|적채');
C('채소·버섯','냉장실','count','봉','콩나물|숙주|숙주나물|깻잎|시금치|청경채|부추|미나리|쑥갓|로메인|루꼴라|케일|두릅|취나물|고사리|도라지|더덕|죽순|방울토마토|샐러드채소|옥수수');
C('채소·버섯','실온','count','개','양파|적양파|감자|고구마');
C('채소·버섯','냉동실','level','개','간마늘|다진마늘|편마늘|간생강|다진생강|냉동마늘|냉동대파|냉동야채|냉동채소|냉동브로콜리|냉동옥수수');
C('과일','냉장실','count','개','사과|아보카도|딸기|포도|복숭아|수박|참외|귤|오렌지|레몬|키위|망고|블루베리|배|파인애플|자몽|체리|자두|천도복숭아|홍시|단감|샤인머스캣|청포도|무화과|석류|라임|유자|한라봉|천혜향|파파야');
C('과일','실온','count','개','바나나');
C('과일','냉동실','level','개','갈은 배(냉동)|갈아 놓은 배(냉동)|냉동딸기|냉동블루베리|냉동망고|냉동바나나|냉동과일');
C('유제품·달걀','냉장실','count','개','달걀|계란|메추리알|계란흰자|계란노른자|요거트|요구르트|그릭요거트|플레인요거트|슬라이스치즈|체다치즈|스트링치즈',false);
C('유제품·달걀','냉장실','level','개','우유|저지방우유|초코우유|버터|마가린|무염버터|가염버터|치즈|모짜렐라치즈|모짜렐라|파마산치즈|크림치즈|리코타치즈|생크림|휘핑크림|사워크림|연유');
C('유제품·달걀','실온','count','팩','멸균우유|두유|아몬드밀크|오트밀크');
C('통조림·건조식품','실온','count','개','참치캔|캔참치|참기름 팩참치|팩참치|콘옥수수|옥수수캔|토마토캔|스팸|런천미트|통조림|골뱅이캔|고등어통조림|꽁치통조림|황도캔|병아리콩캔');
C('통조림·건조식품','실온','level','개','김|김가루|김자반|도시락김|조미김|김밥김|미역|다시마|건새우|디포리|멸치|황태|북어|오징어채|진미채|쥐포|건표고|목이버섯(건조)|말린과일|땅콩|아몬드|호두|캐슈넛|견과류|건포도|건크랜베리|해바라기씨|호박씨',true);
C('가공식품·완제품','냉장실','count','팩','두부|연두부|순두부|어묵|맛살|게맛살|낫또|햄|소시지|비엔나소시지|부어스트소시지|프랑크소시지|슬라이스햄|베이컨|유부|통유부|잘린유부|유부초밥|훈제계란');
C('가공식품·완제품','냉장실','level','개','김치|배추김치|깍두기|열무김치|총각김치|묵은지|김장김치|오이소박이|깻잎장아찌|무말랭이|단무지|피클|올리브|케이퍼|할라피뇨|청양고추맵짤이|오징어젓갈|오징어젓|새우젓|명란젓|낙지젓|장아찌');
C('가공식품·완제품','냉동실','count','개','만두|냉동만두|치킨너겟|갈비산적(냉동)|함박스테이크(냉동)|함박스테이크|동그랑땡|돈까스|돈가스|떡갈비|핫바|핫도그|냉동피자|냉동치킨|감자튀김|해시브라운|군만두|춘권|아이스크림|밀키트|냉동밀키트|냉동유부|식빵(냉동)');
C('가공식품·완제품','실온','count','개','즉석카레|즉석짜장|카레|짜장|레토르트|즉석국|라면스프|빵|식빵|모닝빵|바게트|크루아상|베이글|크래커|과자|비스킷|초콜릿|사탕');
C('음료·주류','실온','count','개','생수|탄산수|콜라|제로콜라|사이다|탄산음료|주스|오렌지주스|사과주스|커피|캔커피|맥주|소주|와인');
C('음료·주류','실온','level','개','원두|커피가루|인스턴트커피|홍차|녹차|보리차|차|얼그레이|루이보스');
// Common multi-cuisine additions not already in the reference map.
C('채소·버섯','냉장실','count','개','풋고추|홍고추|꽈리고추');
C('육류','냉동실','count','팩','돼지고기 등심|소고기 국거리');
C('수산물','냉동실','count','팩','삼치|참치|조기|굴비');
C('소스·오일','냉장실','level','개','두반장|춘장|마라소스|마라탕소스|스테이크소스|토마토페이스트|바질페스토|겨자|타르타르소스|참깨소스|불고기양념|갈비양념',true);
C('소스·오일','실온','level','개','고추기름|청주|멥쌀식초',true);
C('곡류·면류','실온','level','개','멥쌀|쌀국수|중국당면|건면',true);
C('곡류·면류','냉장실','count','인분','라멘면|곤약면');
C('곡류·면류','실온','count','개','짜장라면|즉석잡곡밥');
C('통조림·건조식품','실온','count','개','캔햄|고추참치|토마토홀');
C('육수·국물','실온','count','팩','우동육수|냉면육수|해물육수|닭육수');
C('가공식품·완제품','냉동실','count','개','탕수육|냉동돈까스|냉동새우튀김');
C('가공식품·완제품','실온','count','개','컵밥|즉석스프|즉석국밥');
C('과일','냉장실','count','개','감|멜론');
C('음료·주류','실온','count','개','막걸리|식혜');
C('음료·주류','실온','level','개','커피믹스|말차|둥굴레차');
/* The picker is a practical curated list, not a claim that every item has a measured
   national purchase rank. Priority: frequently consumed foods (KHIDI 2023),
   grocery/ready-meal household habits (KREI 2025), then versatile common cooking staples.
   The reference map retains extended products and aliases for explicit search/input. */
const commonNames=(
 // Grains / noodles
 '쌀|현미|찹쌀|흑미|잡곡|보리|귀리|오트밀|검은콩|병아리콩|팥|녹두|누룽지|라면|컵라면|짜장라면|비빔면|즉석밥|즉석죽|시리얼|그래놀라|스파게티|펜네|푸실리|마카로니|소면|당면|넓적당면|메밀면|쌀국수면|라이스페이퍼|칼국수|수제비|우동면|쫄면|냉면|중화면|떡국떡|떡볶이떡|또띠아|냉동밥|냉동볶음밥|'+
 // Meat / fish
 '돼지고기|삼겹살|목살|앞다리살|뒷다리살|돼지갈비|다진 돼지고기|소고기|소고기 국거리|다진 소고기|등심|안심|차돌박이|우삼겹|불고기|양지|소갈비|닭고기|닭가슴살|닭다리살|닭날개|닭안심|오리고기|'+
 '고등어|삼치|연어|갈치|참치|꽁치|가자미|조기|명태|동태|대구|새우|탈각새우|오징어|낙지|주꾸미|문어|바지락|홍합|전복|굴|꽃게|해물모둠|명란|'+
 // Produce
 '양파|대파|쪽파|마늘|다진마늘|감자|고구마|당근|무|양배추|배추|알배추|상추|양상추|깻잎|오이|애호박|단호박|가지|콩나물|숙주|시금치|부추|미나리|풋고추|청양고추|홍고추|꽈리고추|파프리카|피망|브로콜리|토마토|방울토마토|팽이버섯|새송이버섯|느타리버섯|표고버섯|양송이버섯|목이버섯|생강|청경채|쑥갓|셀러리|아스파라거스|연근|우엉|고사리|도라지|옥수수|냉동채소|'+
 '사과|배|바나나|귤|오렌지|딸기|포도|복숭아|수박|참외|키위|망고|블루베리|아보카도|레몬|파인애플|자두|감|멜론|'+
 // Eggs / dairy
 '달걀|메추리알|우유|멸균우유|두유|요거트|요구르트|그릭요거트|버터|슬라이스치즈|체다치즈|모짜렐라치즈|크림치즈|파마산치즈|생크림|'+
 // Seasoning / sauces
 '소금|천일염|맛소금|설탕|후추|고춧가루|미원|다시다|참깨|들깨가루|알룰로스(가루형)|카레가루|파슬리|바질|오레가노|시나몬|월계수잎|'+
 '식용유|콩기름|카놀라유|올리브유|참기름|들기름|식초|사과식초|발사믹식초|국간장|진간장|양조간장|맛술|청주|물엿|올리고당|알룰로스(액상형)|꿀|메이플시럽|참치액|멸치액젓|까나리액젓|굴소스|고추장|된장|미소된장|쌈장|초고추장|마요네즈|케첩|머스타드|쯔유|데리야끼소스|돈가스소스|바베큐소스|스위트칠리소스|스리라차|와사비|참깨드레싱|오리엔탈드레싱|샐러드드레싱|땅콩버터|비빔장|레몬즙|핫소스|토마토소스|크림소스|로제소스|딸기잼|매실청|유자청|고추기름|두반장|춘장|마라소스|피시소스|토마토페이스트|겨자|연두|'+
 // Powder / baking, broth
 '밀가루|박력분|중력분|강력분|부침가루|튀김가루|감자전분|옥수수전분|찹쌀가루|빵가루|베이킹파우더|베이킹소다|코코아가루|핫케이크가루|미숫가루|'+
 '육수코인|치킨스톡|다시팩|사골육수|멸치육수|다시마육수|우동육수|냉면육수|가쓰오부시|'+
 // Shelf stable / prepared
 '캔참치|스팸|콘옥수수|골뱅이캔|고등어통조림|꽁치통조림|토마토캔|김|김가루|김자반|미역|다시마|멸치|건새우|황태|북어|진미채|아몬드|호두|견과류|'+
 '두부|연두부|순두부|어묵|맛살|낫또|햄|소시지|베이컨|유부|훈제오리|배추김치|깍두기|열무김치|단무지|피클|올리브|장아찌|새우젓|오징어젓갈|명란젓|만두|치킨너겟|동그랑땡|돈가스|떡갈비|함박스테이크|핫도그|감자튀김|냉동피자|냉동치킨|밀키트|즉석카레|즉석짜장|즉석국|컵밥|식빵|모닝빵|바게트|베이글|과자|초콜릿|아이스크림|'+
 '생수|탄산수|콜라|제로콜라|사이다|주스|커피|원두|커피믹스|홍차|녹차|보리차|맥주|소주|와인|식혜'
).split('|');
const commonRank=new Map(commonNames.map((name,index)=>[norm(name),index]));
const pickerSynonyms=[['달걀','계란'],['올리브유','올리브오일'],['캔참치','참치캔'],['육수코인','코인육수'],['돈가스','돈까스'],['돈가스소스','돈까스소스'],['주꾸미','쭈꾸미'],['셀러리','샐러리'],['소고기','쇠고기'],['쌀','백미','멥쌀'],['다진마늘','간마늘'],['스파게티','파스타'],['스팸','캔햄','런천미트'],['미소된장','미소'],['머스타드','머스터드']].map(g=>g.map(norm));
function pickerSearchTerms(q){const g=pickerSynonyms.find(g=>g.includes(q));return g?[...new Set([q,...g])]:[q]}

const basicNames='쌀|라면|즉석밥|소금|설탕|후추|고춧가루|참깨|다시다|식용유|참기름|들기름|올리브유|식초|진간장|국간장|맛술|물엿|고추장|된장|쌈장|굴소스|마요네즈|케첩|육수코인|밀가루|부침가루|달걀|우유|버터|양파|대파|마늘|감자|당근|무|애호박|오이|두부|배추김치|김|캔참치'.split('|');
const aliasNames=new Map(Object.entries({'애플사이다비기너':'애플 사이다 비니거','애플사이다비니거':'애플 사이다 비니거','담시다':'다시다','고추가루':'고춧가루','굴소쓰':'굴소스','굴쏘스':'굴소스','삼겹쌀':'삼겹살','마요내즈':'마요네즈','마요네쓰':'마요네즈','팽이벗섯':'팽이버섯','개란':'계란','게란':'계란','진강장':'진간장','간쟝':'간장','참기룸':'참기름','들기룸':'들기름','치킨스탁':'치킨스톡','치킨스턱':'치킨스톡','케찹':'케첩','간 마늘':'간마늘','돈까스':'돈가스','삼겹':'삼겹살'}).map(([a,b])=>[norm(a),b]));
let learnedNames=new Map();
function suggestedName(name){const n=norm(name);return learnedNames.get(n)||aliasNames.get(n)||''}
function catalogMatch(name){
 const n=norm(name), original=String(name).trim();
 let e=catalog.get(n)||catalog.get(norm(suggestedName(name)));
 if(!e){
  // Keep variant/brand names intact; match the base name and explicit storage descriptor.
  const stem=norm(original.replace(/\s*[(（\[【].*$/u,''));
  e=catalog.get(stem);
 }
 if(!e){
  // Prefer longer meaningful food names and rule out single-character false matches.
  const matches=[...catalog.entries()].filter(([k])=>k.length>=2&&n.includes(k)).sort((a,b)=>b[0].length-a[0].length);
  const rule=[[/육수|스톡|다시팩/,'육수코인'],[/소스|드레싱|마요|장국/,'굴소스'],[/라면|짜장면/,'라면'],[/통조림|캔참치|참치캔/,'캔참치'],[/가루|전분/,'밀가루']].find(([re])=>re.test(n));
  if(rule)e=catalog.get(norm(rule[1]));else e=matches[0]?.[1];
 }
 if(!e)return null;
 let place=e.place;
 if(/냉동/.test(n))place='냉동실';else if(/냉장/.test(n))place='냉장실';else if(/실온|상온|멸균/.test(n))place='실온';
 return {...e,place};
}
function guess(name){
 const e=catalogMatch(name);
 const category=e?.category||'기타',place=e?.place||(/냉동/.test(name)?'냉동실':/냉장/.test(name)?'냉장실':/실온|상온/.test(name)?'실온':'기타');
 return {category:state.categories.includes(category)?category:state.categories.includes('기타')?'기타':state.categories[0],place:state.places.includes(place)?place:state.places.includes('기타')?'기타':state.places[0],kind:e?.kind||'count',unit:e?.unit||'개',staple:basicNames.some(n=>norm(n)===norm(e?.name||name))};
}
function base(name){return {id:id(),name,...guess(name),quantity:1,level:2,spare:0,expiry:'',opened:'',memo:'',threshold:1}}
function kindForUnit(u){return /^(g|kg|mg|ml|L|oz|lb)$/i.test(u)?'weight':'count'}
function numericKind(k){return k==='level'?'level':'count'}
function splitIngredients(text){
 const out=[],stack=[],pairs={'(':')','（':'）','[':']','［':'］','{':'}','【':'】'};
 const closers=new Set(Object.values(pairs));let part='';
 const push=()=>{if(part.trim())out.push(part.trim());part='';};
 for(let i=0;i<text.length;i++){
  const c=text[i];if(pairs[c])stack.push(pairs[c]);else if(closers.has(c)){if(stack.pop()!==c)throw Error('괄호가 맞지 않습니다. 이름의 괄호를 확인하세요.');}
  if(!stack.length&&/[,，;；\n\r]/.test(c)){
   // Preserve a thousands separator inside a number followed by a unit or decimal.
   if(c===','&&/\d$/.test(part)&&/^\d{3}(?=,\d{3}|\.\d|\s*(?:개|g|kg|ml|L|팩|병|봉|통|원)\b|\s*(?:개|팩|병|봉|통)(?:[,，;\n\r]|$))/i.test(text.slice(i+1)))part+=c;else push();
  }else part+=c;
 }
 if(stack.length)throw Error('닫는 괄호가 없습니다. 내용을 확인하세요.');
 push();return out;
}
const unitsRE='킬로그램|킬로|키로|그램|밀리리터|리터|kg|mg|ml|g|l|봉지|인분|개|팩|병|봉|캔|통|포|판|마리|줄|단|대|장|알|모|쪽|송이|상자|박스|묶음|근|컵';
function parseIngredient(part){
 let name=part.trim(), quantity=null, unit='',level=null;
 const m=name.match(new RegExp('^(.*?)\\s*(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*('+unitsRE+')$','i'));
 if(m&&m[1].trim()){
  name=m[1].trim();quantity=Number(m[2].replace(/,/g,''));unit=({'킬로그램':'kg','킬로':'kg','키로':'kg','그램':'g','밀리리터':'ml','리터':'L','봉지':'봉','l':'L'})[m[3].toLowerCase()]||m[3].toLowerCase();if(unit==='근'){quantity*=600;unit='g'}
 }else{
  const r=name.match(/^(.*?)\s+(소진|얼마 안 남음|조금|보통|넉넉함|넉넉|가득)$/);
  if(r&&r[1].trim()){name=r[1].trim();level=({'소진':0,'얼마 안 남음':1,'조금':1,'보통':2,'넉넉함':3,'넉넉':3,'가득':4})[r[2]];}
 }
 let defaults=guess(name),existing=state.items.filter(i=>norm(i.name)===norm(name));
 if(existing.length===1)defaults={category:existing[0].category,place:existing[0].place,kind:existing[0].kind,unit:existing[0].unit,staple:existing[0].staple};
 return {name,...defaults,kind:quantity!==null?kindForUnit(unit):level!==null?'level':defaults.kind,quantity:quantity??1,unit:unit||defaults.unit,level:level??2,spare:0,known:!!catalogMatch(name)||existing.length>0,suggestion:suggestedName(name),explicit:quantity!==null||level!==null};
}

function modeButtons(kind){return `<div class="mode-buttons" role="group" aria-label="관리 방식"><button type="button" data-mode="count" aria-pressed="${numericKind(kind)==='count'}">수량 · 중량</button><button type="button" data-mode="level" aria-pressed="${kind==='level'}">잔량</button></div>`}
function markMode(root,k){root.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===numericKind(k))))}
function openEdit(i=null){
 let x=i||base('');$('editId').value=i?i.id:'';$('editTitle').textContent=i?'재료 수정':'재료 추가';$('name').value=x.name;$('category').innerHTML=options(state.categories);$('place').innerHTML=options(state.places);
 for(let k of ['category','place','kind','quantity','unit','level','spare','expiry','opened','memo','threshold'])$(k).value=x[k];
 $('staple').checked=x.staple;$('editExtra').open=false;$('name').dataset.previous=x.name;
 $('ingredientNames').innerHTML=[...new Set(commonNames.concat(state.items.map(i=>i.name),[...catalog.values()].map(e=>e.name)))].map(n=>`<option value="${esc(n)}"></option>`).join('');
 $('editHint').textContent='';let prev=$('deleteItem');if(prev)prev.remove();
 if(i){let b=document.createElement('button');b.type='button';b.id='deleteItem';b.className='danger';b.textContent='재료 삭제';b.onclick=()=>{if(confirm(`${i.name}을 삭제할까요?`)){const prior=state;state={...state,items:state.items.filter(x=>x.id!==i.id),shopping:state.shopping.map(s=>s.itemId===i.id?{...s,itemId:null}:s)};if(!save()){state=prior;return}$('editDialog').close();render();toast('삭제했습니다.')}};$('editForm').append(b)}
 updateKind();$('editDialog').showModal();
}
function updateKind(){let k=$('kind').value,isLevel=k==='level';$('quantityFields').hidden=isLevel;$('levelFields').hidden=!isLevel;$('thresholdField').hidden=isLevel;$('quantity').disabled=isLevel;$('spare').disabled=!isLevel;$('threshold').disabled=isLevel;$('levelText').textContent=levels[+$('level').value];markMode($('editModes'),k);}
$('add').onclick=()=>openEdit();$('editModes').onclick=e=>{let b=e.target.closest('[data-mode]');if(!b)return;$('kind').value=b.dataset.mode==='level'?'level':kindForUnit($('unit').value);updateKind();};$('level').oninput=updateKind;
function applyEditName(){let name=$('name').value.trim();if($('editId').value||!name||name===$('name').dataset.previous)return;$('name').dataset.previous=name;const oldMatches=state.items.filter(i=>norm(i.name)===norm(name));const g=oldMatches.length===1?oldMatches[0]:guess(name);for(let k of ['category','place','kind','unit'])$(k).value=g[k];$('staple').checked=g.staple;updateKind();$('editHint').textContent=catalogMatch(name)?'추천 분류와 보관 장소를 적용했습니다.': '분류와 보관 장소를 확인하세요.';}
$('name').onchange=applyEditName;
$('editForm').onsubmit=e=>{
 e.preventDefault();applyEditName();let old=state.items.find(i=>i.id===$('editId').value),unit=$('unit').value.trim()||'개',kind=$('kind').value==='level'?'level':kindForUnit(unit);
 // Preserve the previous serialized kind for unchanged numeric entries.
 if(old&&old.kind!=='level'&&kind!=='level'&&old.unit===unit)kind=old.kind;
 let x={id:old?.id||id(),name:$('name').value.trim(),category:$('category').value,place:$('place').value,kind,quantity:num($('quantity').value),unit,level:+$('level').value,spare:Math.floor(num($('spare').value)),expiry:$('expiry').value,opened:$('opened').value,memo:$('memo').value.trim(),staple:$('staple').checked,threshold:num($('threshold').value)};
 if(!x.name||!state.categories.includes(x.category)||!state.places.includes(x.place))return;
 if(x.kind!=='level'&&(!$('quantity').value||!Number.isFinite(+$('quantity').value)))return toast('수량을 입력하세요.');
 let duplicate=state.items.find(i=>i.id!==x.id&&norm(i.name)===norm(x.name)&&i.place===x.place);if(duplicate&&!confirm('같은 이름과 장소의 재료가 있습니다. 별도 항목으로 저장할까요?'))return;
 const prior=state;state={...state,items:old?state.items.map(i=>i.id===x.id?x:i):[...state.items,x],shopping:old?state.shopping.map(s=>s.itemId===x.id?{...s,name:x.name}:s):state.shopping};
 if(!save()){state=prior;return}$('editDialog').close();render();toast('저장했습니다.');
};

document.addEventListener('click',e=>{let b=e.target.closest('[data-close]');if(b){const d=$(b.dataset.close);if(['bulkDialog','catalogDialog','editDialog'].includes(d.id)&&typeof window.PantryBack==='function')window.PantryBack();else d.close()}});
function addShop(name,itemId=null){name=name.trim();if(!name)return;if(state.shopping.some(s=>itemId&&s.itemId===itemId||norm(s.name)===norm(name))){toast('이미 장보기 목록에 있어요.');return}let matches=state.items.filter(i=>norm(i.name)===norm(name));state.shopping.push({id:id(),name,itemId:itemId||(matches.length===1?matches[0].id:null),checked:false});commit('장보기 목록에 담았어요.')}
$('shopForm').onsubmit=e=>{e.preventDefault();addShop($('shopName').value);$('shopName').value=''};$('shopItems').onchange=e=>{let r=e.target.closest('[data-sid]');if(r&&e.target.type==='checkbox'){state.shopping.find(s=>s.id===r.dataset.sid).checked=e.target.checked;commit()}};$('shopItems').onclick=e=>{let r=e.target.closest('[data-sid]');if(r&&e.target.closest('[data-remove]')){state.shopping=state.shopping.filter(s=>s.id!==r.dataset.sid);commit()}};$('suggestions').onclick=e=>{let r=e.target.closest('[data-id]');if(r&&e.target.closest('[data-suggest]')){let i=state.items.find(x=>x.id===r.dataset.id);addShop(i.name,i.id)}};
$('completeShop').onclick=()=>{let rows=state.shopping.filter(s=>s.checked);$('purchaseRows').innerHTML=rows.map(s=>{let i=state.items.find(i=>i.id===s.itemId);return `<div class="reviewrow" data-sid="${esc(s.id)}"><strong>${esc(s.name)}</strong><label>구매 수량 (${esc(i?.kind==='level'?'개':i?.unit||'개')})<input type="number" inputmode="decimal" min="0" step="${i?.kind==='level'?1:'any'}" value="1"></label>${i?'':'<label>보관 장소<select>'+state.places.map(p=>'<option'+(p===guess(s.name).place?' selected':'')+'>'+esc(p)+'</option>').join('')+'</select></label>'}</div>`}).join('');$('purchaseDialog').showModal()};
$('savePurchase').onclick=()=>{let rows=[...$('purchaseRows').querySelectorAll('[data-sid]')];if(rows.some(r=>!r.querySelector('input').checkValidity()||!r.querySelector('input').value||+r.querySelector('input').value<=0)){toast('구매 수량을 0보다 크게 입력하세요.');return}for(let r of rows){let s=state.shopping.find(s=>s.id===r.dataset.sid),q=+r.querySelector('input').value,i=state.items.find(i=>i.id===s.itemId);if(!i){i=base(s.name);i.place=r.querySelector('select').value;i.kind='count';i.quantity=0;state.items.push(i)}if(i.kind==='level'){i.spare+=Math.floor(q)}else i.quantity=Math.round((i.quantity+q)*1000)/1000;state.shopping=state.shopping.filter(x=>x.id!==s.id)}$('purchaseDialog').close();commit('구매한 재료를 반영했습니다.')};
for(let [form,input,field] of [['catForm','catName','categories'],['placeForm','placeName','places']])$(form).onsubmit=e=>{e.preventDefault();let v=$(input).value.trim();if(v&&v!=='all'&&!state[field].includes(v)){state[field].push(v);commit('추가했습니다.')}$(input).value=''};
for(let el of [$('catList'),$('placeList')])el.onclick=e=>{let b=e.target.closest('button');if(!b)return;let field=b.dataset.list||b.dataset.deleteList,v=b.dataset.value,prop=field==='categories'?'category':'place';if(b.dataset.list){let n=prompt('새 이름',v)?.trim();if(!n||n==='all'||state[field].includes(n))return;state[field]=state[field].map(x=>x===v?n:x);state.items.forEach(i=>{if(i[prop]===v)i[prop]=n});commit('이름을 변경했어요.')}else{if(state[field].length===1||state.items.some(i=>i[prop]===v)){toast('사용 중이거나 마지막 항목은 삭제할 수 없습니다.');return}state[field]=state[field].filter(x=>x!==v);commit('삭제했어요.')}};
// Bulk entry: add new ingredients only. Existing same-name/place entries are excluded.
const vrow=(el,k)=>el.querySelector(`[data-${k}]`);
function clearReview(){$('review').replaceChildren();$('bulkReviewHead').hidden=true;$('bulkFooter').hidden=true;$('reviewSummary').textContent='';$('bulkInput').hidden=false;}
function openBulk(text=''){$('bulkText').value=text;clearReview();$('bulkDialog').showModal();}
function parseBulk(){
 let rows;try{rows=splitIngredients($('bulkText').value).map(parseIngredient);}catch(e){toast(e.message);return}
 if(!rows.length){toast('등록할 재료를 입력하세요.');return}
 if(rows.length>500){toast('한 번에 500개까지 등록할 수 있습니다.');return}
 showReview(rows);
}
function showReview(rows){
 const seen=new Set();
 $('review').innerHTML=rows.map(r=>{
  const key=JSON.stringify([norm(r.name),r.place]),dup=seen.has(key)||state.items.some(i=>norm(i.name)===norm(r.name)&&i.place===r.place);seen.add(key);
  return `<article class="reviewrow bulk-row"><div class="bulk-row-head"><label class="check"><input data-include type="checkbox" ${dup?'':'checked'}><strong data-display>${esc(r.name)}</strong></label><span data-duplicate class="bulk-existing" ${dup?'':'hidden'}>이미 등록됨</span></div><div class="meta" data-meta></div>${r.suggestion&&norm(r.suggestion)!==norm(r.name)?`<button class="bulk-suggestion" data-suggest-name="${esc(r.suggestion)}" type="button">${esc(r.suggestion)}(으)로 수정</button>`:''}<input type="hidden" data-kind value="${r.kind}"><div data-primary><div class="two bulk-quantity" data-qwrap><label>수량 · 중량<input data-q aria-label="${esc(r.name)} 수량" type="number" inputmode="decimal" min="0" step="any" value="${r.quantity}"></label><label>단위<input data-unit list="units" value="${esc(r.unit)}" maxlength="24"></label></div><div data-lwrap><div class="bulk-levelhead"><span>잔량</span><strong data-leveltext></strong></div><input data-lv aria-label="${esc(r.name)} 잔량" type="range" min="0" max="4" step="1" value="${r.level}"></div></div><details><summary>분류 · 장소 · 관리 방식</summary><div class="two"><label>이름<input data-name value="${esc(r.name)}" maxlength="180"></label><label>분류<select data-category>${options(state.categories)}</select></label></div><label>보관 장소<select data-place>${options(state.places)}</select></label><div data-modewrap>${modeButtons(r.kind)}</div><label data-sparewrap>미개봉 여분<input data-spare type="number" inputmode="numeric" min="0" step="1" value="0"></label><label class="check"><input data-staple type="checkbox" ${r.staple?'checked':''}>항상 구비</label></details></article>`;
 }).join('');
 [...$('review').children].forEach((el,j)=>{
  const r=rows[j],v=k=>vrow(el,k);v('category').value=r.category;v('place').value=r.place;
  el.dataset.originalName=r.name;el.dataset.known=String(r.known);
  const update=()=>{
   const isLevel=v('kind').value==='level',name=v('name').value.trim(),place=v('place').value;
   v('qwrap').hidden=isLevel;v('lwrap').hidden=!isLevel;v('sparewrap').hidden=!isLevel;v('primary').hidden=!v('include').checked;markMode(el,v('kind').value);
   v('leveltext').textContent=levels[+v('lv').value];
   v('display').textContent=name||'이름 확인';const duplicate=state.items.some(i=>norm(i.name)===norm(name)&&i.place===place);
   v('duplicate').hidden=!duplicate;
   v('meta').textContent=[v('category').value,place,isLevel&&+v('spare').value?'여분 '+v('spare').value+'개':'',el.dataset.known==='false'?'직접 설정':'' ].filter(Boolean).join(' · ');
  };
  function applyName(){
   let name=v('name').value.trim();if(!name)return;let g=guess(name),existing=state.items.filter(i=>norm(i.name)===norm(name));if(existing.length===1)g=existing[0];
   v('category').value=g.category;v('place').value=g.place;el.dataset.known=String(!!catalogMatch(name)||!!existing.length);
   if(!r.explicit){v('kind').value=g.kind;v('unit').value=g.unit;v('staple').checked=g.staple;}update();
  }
  v('name').addEventListener('change',applyName);
  el.querySelector('[data-suggest-name]')?.addEventListener('click',e=>{v('name').value=e.currentTarget.dataset.suggestName;e.currentTarget.hidden=true;applyName();update();});
  el.querySelector('[data-modewrap]').onclick=e=>{let b=e.target.closest('[data-mode]');if(!b)return;v('kind').value=b.dataset.mode==='level'?'level':kindForUnit(v('unit').value);update();};
  el.addEventListener('input',update);el.addEventListener('change',()=>{update();reviewSummary();});el.refreshReview=update;update();
 });
 $('bulkInput').hidden=true;$('bulkReviewHead').hidden=false;$('bulkFooter').hidden=false;reviewSummary();$('bulkDialog').scrollTop=0;
}
function reviewSummary(){let all=[...$('review').children],selected=all.filter(r=>vrow(r,'include').checked);$('reviewSummary').textContent=`${all.length}개 · ${selected.length}개 선택`;$('saveBulk').disabled=!selected.length;$('saveBulk').textContent=`${selected.length}개 저장`;}
$('voice').onclick=()=>openBulk();$('parse').onclick=parseBulk;
$('bulkBack').onclick=()=>{if(confirm('목록 수정 내용을 지우고 입력 화면으로 돌아갈까요?'))clearReview();};
$('bulkAll').onclick=()=>{const seen=new Set();for(const el of $('review').children){const name=vrow(el,'name').value,place=vrow(el,'place').value,key=JSON.stringify([norm(name),place]);vrow(el,'include').checked=!seen.has(key)&&!state.items.some(i=>norm(i.name)===norm(name)&&i.place===place);seen.add(key);el.refreshReview()}reviewSummary()};
$('bulkNone').onclick=()=>{for(const el of $('review').children){vrow(el,'include').checked=false;el.refreshReview()}reviewSummary()};
$('saveBulk').onclick=()=>{
 if(!$('bulkDialog').open)return;
 const rows=[...$('review').children].filter(r=>vrow(r,'include').checked),working=[...state.items],before=state;
 function invalid(r,msg){r.querySelector('details').open=true;r.scrollIntoView({block:'nearest'});toast(msg);return false}
 for(const r of rows){
  const v=k=>vrow(r,k),val=k=>v(k).value,name=val('name').trim(),category=val('category'),place=val('place'),unit=val('unit').trim()||'개',kind=val('kind')==='level'?'level':kindForUnit(unit),quantity=Number(val('q')),level=Number(val('lv')),spare=Number(val('spare'));
  if(!name)return invalid(r,'재료 이름을 입력하세요.');
  if(!state.categories.includes(category)||!state.places.includes(place))return invalid(r,`${name}: 분류 및 장소를 확인하세요.`);
  if(working.some(i=>norm(i.name)===norm(name)&&i.place===place))return invalid(r,`${name}: 같은 장소에 이미 있습니다. 선택을 해제하거나 장소를 변경하세요.`);
  if(kind!=='level'&&(!val('q')||!Number.isFinite(quantity)||quantity<0||!v('q').checkValidity()))return invalid(r,`${name}: 수량을 확인하세요.`);
  if(kind==='level'&&(!Number.isInteger(spare)||spare<0||!v('spare').checkValidity()))return invalid(r,`${name}: 여분은 0 이상의 정수로 입력하세요.`);
  working.push({...base(name),category,place,kind,quantity:kind==='level'?1:quantity,unit,level,spare:kind==='level'?spare:0,staple:v('staple').checked});
 }
 if(!rows.length)return;
 state={...state,items:working};
 if(!save()){state=before;return;}
 $('bulkDialog').close();render();toast(`${rows.length}개 재료를 저장했습니다.`);
};
// Searchable catalog; selections persist while searching/filtering, and no inventory changes until review save.
let catalogSelected=new Set();
function catalogVisible(){
 const q=norm($('catalogSearch').value),cat=$('catalogCategory').value,only=$('catalogOnly').checked,terms=pickerSearchTerms(q);
 return [...catalog.values()].filter(e=>{
  const k=norm(e.name),selected=catalogSelected.has(k);
  if(cat!=='all'&&e.category!==cat)return false;
  if(only&&!selected)return false;
  if(q)return terms.some(term=>k.includes(term));
  return selected||commonRank.has(k);
 }).sort((a,b)=>{
  const x=norm(a.name),y=norm(b.name);
  if(q){const rank=k=>k===q?0:terms.includes(k)?1:k.startsWith(q)?2:3;const d=rank(x)-rank(y);if(d)return d;}
  return (commonRank.get(x)??100000)-(commonRank.get(y)??100000)||a.name.localeCompare(b.name,'ko');
 });
}
function catalogCount(){const n=catalogSelected.size;$('catalogCount').textContent=`${n}개 선택`;$('catalogReview').disabled=!n;$('catalogReview').textContent=`${n}개 확인하기`;}
function renderCatalog(){
 const visible=catalogVisible();$('catalogItems').innerHTML=visible.length?cats.map(c=>{const list=visible.filter(e=>e.category===c);if(!list.length)return '';return `<section class="catalog-section"><h3>${esc(c)}</h3><div class="catalog-grid">${list.map(e=>`<label class="catalog-card"><input type="checkbox" data-entry="${esc(norm(e.name))}" ${catalogSelected.has(norm(e.name))?'checked':''}><span><strong>${esc(e.name)}</strong></span></label>`).join('')}</div></section>`}).join(''):'<p class="muted">표시할 재료가 없습니다.</p>';catalogCount();
}
function openCatalog(preset=false){
 catalogSelected=new Set(preset?basicNames.map(norm).filter(n=>catalog.has(n)&&!state.items.some(i=>norm(i.name)===n)):[]);
 $('catalogTitle').textContent=preset?'기본 재료 선택':'식재료 선택';$('catalogSearch').value='';$('catalogCategory').innerHTML=options(cats,true,'전체 분류');$('catalogOnly').checked=preset;renderCatalog();$('catalogDialog').showModal();
}
$('startPreset').onclick=()=>openCatalog(true);$('startManual').onclick=()=>openBulk();$('catalogOpen').onclick=()=>openCatalog(false);
$('bulkCatalog').onclick=()=>{if($('bulkText').value.trim()&&!confirm('입력한 내용을 지우고 재료 선택 화면을 열까요?'))return;$('bulkDialog').close();openCatalog(false);};
$('catalogSearch').oninput=()=>{if($('catalogSearch').value.trim())$('catalogOnly').checked=false;renderCatalog();};$('catalogCategory').onchange=renderCatalog;$('catalogOnly').onchange=renderCatalog;
$('catalogItems').onchange=e=>{const key=e.target.dataset.entry;if(!key)return;if(e.target.checked)catalogSelected.add(key);else catalogSelected.delete(key);catalogCount();if($('catalogOnly').checked)renderCatalog()};
$('catalogAll').onclick=()=>{for(const e of catalogVisible())catalogSelected.add(norm(e.name));renderCatalog()};
$('catalogNone').onclick=()=>{for(const e of catalogVisible())catalogSelected.delete(norm(e.name));renderCatalog()};
$('catalogReview').onclick=()=>{const names=[...catalogSelected].map(k=>catalog.get(k)?.name).filter(Boolean);if(!names.length)return;if(names.length>500){toast('한 번에 500개까지 선택할 수 있습니다.');return;}$('catalogDialog').close();openBulk(names.join('\n'));parseBulk();};

function download(data,name,type){let b=data instanceof Blob?data:new Blob([data],{type});let u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)}
const headers=['분류','재료명','보관 장소','재고','상태','미개봉 여분','소비기한','개봉일','상시 구비','메모'];const row=i=>[i.category,i.name,i.place,i.kind==='level'?levels[i.level]:amount(i),empty(i)?'소진':low(i)?'부족':'정상',i.kind==='level'?i.spare:'',i.expiry,i.opened,i.staple?'예':'아니오',i.memo];function outputItems(){let c=$('outCategory').value,p=$('outPlace').value;return state.items.filter(i=>(c==='all'||i.category===c)&&(p==='all'||i.place===p)).sort((a,b)=>state.categories.indexOf(a.category)-state.categories.indexOf(b.category)||a.name.localeCompare(b.name,'ko'))}const shopHeaders=['구매 확인','식재료','구매 수량','메모'];const shopRows=()=>state.shopping.map(s=>[s.checked?'☑':'□',s.name,'','']);
function exportExcel(quick=false){let a=quick?state.items:outputItems();download(makeXlsx([{name:'전체 재고',rows:[headers,...a.map(row)]},{name:'부족 재고',rows:[headers,...a.filter(low).map(row)]},{name:'장보기 목록',rows:[shopHeaders,...shopRows()]}]),`우리집_식재료_${today()}.xlsx`,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');toast('엑셀 파일을 생성했습니다.')}
$('export').onclick=()=>{if(!nativeApp)exportExcel()};$('print').onclick=()=>{let m=$('outMode').value,a=outputItems();let title=m==='shop'?'장보기 목록':m==='low'?'부족 재고':'전체 재고';let h=m==='shop'?shopHeaders:headers.slice(0,7),rows=m==='shop'?shopRows():(m==='low'?a.filter(low):a).map(i=>row(i).slice(0,7));$('printArea').innerHTML=`<h2>우리집 식재료 · ${title}</h2><p>${today()} · ${rows.length}개 항목</p><table><thead><tr>${h.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;window.print()};
$('backup').onclick=async()=>{let data=JSON.stringify(state,null,2),name=`우리집_식재료_백업_${today()}.json`;if(!nativeApp){download(data,name,'application/json');return}const nativeBridge=getNativeBridge();if(!nativeBridge||typeof nativeBridge.saveBackup!=='function'){toast('앱 백업 모듈을 찾을 수 없습니다.');return}try{await nativeBridge.saveBackup({data,name});toast('백업을 저장했습니다.')}catch(e){toast(e?.message||'백업 저장 실패')}};$('restore').onclick=()=>$('backupFile').click();$('backupFile').onchange=async e=>{let f=e.target.files[0];if(!f)return;try{let next=validate(JSON.parse(await f.text()));if(confirm(`재료 ${next.items.length}개와 장보기 ${next.shopping.length}개를 복원할까요? 현재 계정 데이터가 교체되고 다른 기기에도 반영됩니다.`)){state=next;commit('복원했습니다.')}}catch(e){toast('백업 파일이 올바르지 않습니다.')}e.target.value=''};
$('clear').onclick=()=>{if(confirm('이 계정의 재료와 장보기 목록을 모두 삭제할까요? 다른 기기에도 반영됩니다. 먼저 백업을 권장합니다.')){state.items=[];state.shopping=[];commit('초기화했습니다.')}};
let installEvent;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true}};window.addEventListener('appinstalled',()=>{$('install').hidden=true});render();
window.PantryCloud.init({fresh,validate,get:()=>({state,corrections:[...learnedNames].slice(-500)}),set:next=>{state=validate(next.state);learnedNames=new Map(next.corrections.slice(-500));render();},clear:()=>{state=fresh();learnedNames.clear();$('search').value='';$('statusFilter').value='all';$('categoryFilter').value='all';$('placeFilter').value='all';tab('inventory');render();}}).catch(e=>{console.error(e);$('authMessage').textContent='로그인 화면 초기화 실패. 새로고침해 주세요.';});

// Pantry v1.4.1: Android hardware back routing. Native code handles the IME first.
(function(){
  const stack=[], initial=new WeakMap();
  function snapshot(d){
    return JSON.stringify(Array.from(d.querySelectorAll('input:not([type=hidden]):not([type=button]):not([type=submit]),textarea,select')).map(el=>[el.id||el.name||'',el.type==='checkbox'||el.type==='radio'?el.checked:el.value]));
  }
  for(const d of document.querySelectorAll('dialog')){
    const show=d.showModal;
    d.showModal=function(...args){
      const result=show.apply(this,args);
      const i=stack.indexOf(this);if(i>=0)stack.splice(i,1);
      stack.push(this);initial.set(this,snapshot(this));return result;
    };
  }
  window.PantryBack=function(){
    const open=Array.from(document.querySelectorAll('dialog[open]'));
    const d=stack.slice().reverse().find(x=>x.open)||open[open.length-1];
    if(d){
      if(d.dataset.busy==='true'){toast('처리 중입니다. 완료 후 다시 시도하세요.');return 'handled';}
      const recoveryCode=(d.id==='codeDialog'&&$('codeValue').textContent.trim())||(d.id==='adminActionDialog'&&$('adminCodeValue').textContent.trim());
      const changed=initial.has(d)&&initial.get(d)!==snapshot(d);
      let warning=recoveryCode?'복구 코드를 다시 볼 수 없습니다. 코드를 보관했나요?':changed?'입력한 내용을 저장하지 않고 닫을까요?':'';
      if(warning&&!window.confirm(warning))return 'handled';

      d.close();return 'handled';
    }
    if(!$('authScreen').hidden){
      if($('authTitle').textContent==='회원가입'){$('authSwitch').click();return 'handled';}
      return 'exit';
    }
    if(!$('shopping').hidden||!$('settings').hidden){tab('inventory');return 'handled';}
    return 'exit';
  };
})();

window.__pantryReady=true;document.getElementById('startupNotice').hidden=true;
try{if('serviceWorker' in navigator && location.protocol!=='file:' && !nativeApp)navigator.serviceWorker.register('./sw.js').catch(console.warn);}catch(e){console.warn(e)}
