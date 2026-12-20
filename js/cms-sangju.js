/* 상주대회 모듈: 협회 안에서 회차(시즌) 구조로 운영.
   - 2026 4분기: 기록 보관(동결, 기존 사이트 임베드/링크)
   - 2027 1분기부터: 협회 상주 회차로 준비(날짜 미정, 접수 전)
   설정 자유화 1단계: 요강·클럽·접수 기간을 cms_tournaments.config에 실제 저장(미리보기 모드만 localStorage).
   저사양: 폴링 없음, 임베드는 눌렀을 때만 로드. */
(function(){
'use strict';
var C=window.CMS, KEY='cms-sangju-season-v1';
var DEFAULT={season:'2027 1분기',title:'2027 1분기 상주연합대회',date:'',venue:'진우볼링장',status:'준비중',
 guide:'일시·장소·계좌는 관리자 설정에서 입력',clubs:[],periods:{trio12:'',trio3:'',scotch:'',mixed:''}};
function loadLocal(){try{return Object.assign({},DEFAULT,JSON.parse(localStorage.getItem(KEY)||'{}'));}catch(e){return Object.assign({},DEFAULT);}}
var cache=null,rowId=null;
async function load(){
 if(C.state.mode!=='live')return loadLocal();
 try{var rows=await C.db.select('cms_tournaments',{eq:{season:'2027-1'},limit:1});
  if(rows&&rows[0]){rowId=rows[0].id;cache=Object.assign({},DEFAULT,rows[0].config||{},{title:rows[0].title||DEFAULT.title,date:rows[0].event_date||'',venue:rows[0].venue||DEFAULT.venue});return cache;}
 }catch(e){}
 return cache||loadLocal();
}
async function save(s){
 localStorage.setItem(KEY,JSON.stringify(s));cache=s;
 if(C.state.mode!=='live')return;
 var payload={title:s.title,season:'2027-1',event_date:s.date,venue:s.venue,status:'draft',config:s};
 if(rowId)await C.db.update('cms_tournaments',rowId,payload);
 else{var r=await C.db.insert('cms_tournaments',payload);rowId=r&&r.id;}
}
function esc(s){return C.util.esc(s==null?'':String(s));}
async function render(main){
 var s=await load(), can=C.perms&&C.perms.can&&C.perms.can('tournament_manage');
 main.innerHTML='<div class="card"><h2>🎳 상주대회</h2>'+
 '<p><b>'+esc(s.title)+'</b> · '+esc(s.status)+'</p>'+
 '<p>일시: '+(s.date?esc(s.date):'미정')+' · 장소: '+esc(s.venue)+'</p>'+
 '<p>'+esc(s.guide)+'</p>'+
 (s.clubs.length?'<p>클럽: '+s.clubs.map(esc).join(', ')+'</p>':'')+
 '<p style="color:#666">종목별 접수 기간: 3인조 1·2조 '+(esc(s.periods.trio12)||'미정')+' / 3조 '+(esc(s.periods.trio3)||'미정')+' / 스카치 '+(esc(s.periods.scotch)||'미정')+' / 혼성 '+(esc(s.periods.mixed)||'미정')+'</p></div>'+
 '<div class="card"><h3>명단 · 접수 · 실시간 순위 · 스코어보드 · PDF</h3>'+
 '<p>기존 상주 운영 화면을 협회 안에서 그대로 엽니다. 권한·잠금도 기존 계정 기준입니다.</p>'+
 '<button class="btn primary" id="sjOpen">상주 운영 화면 열기</button> '+
 '<a class="btn outline" href="https://gosshek.github.io/Gosshek/?display=1" target="_blank" rel="noopener">스코어보드 새 창</a>'+
 '<div id="sjFrame"></div></div>'+
 '<div class="card"><h3>2026 4분기 기록</h3><p>종료된 대회 기록은 기존 주소에 동결 보관합니다. 데이터는 지우지 않습니다.</p>'+
 '<a class="btn outline" href="https://gosshek.github.io/Gosshek/" target="_blank" rel="noopener">4분기 기록 보기</a></div>'+
 (can?'<div class="card"><h3>관리자 설정 (요강·클럽·접수 기간)</h3>'+
  '<label>대회명 <input id="sjTitle" value="'+esc(s.title)+'"></label><br>'+
  '<label>일시 <input id="sjDate" value="'+esc(s.date)+'" placeholder="예: 2027-03-15 09:30"></label><br>'+
  '<label>장소 <input id="sjVenue" value="'+esc(s.venue)+'"></label><br>'+
  '<label>요강 <textarea id="sjGuide" rows="3">'+esc(s.guide)+'</textarea></label><br>'+
  '<label>클럽 목록(쉼표) <input id="sjClubs" value="'+esc(s.clubs.join(','))+'"></label><br>'+
  '<label>접수 1·2조 <input id="sjP1" value="'+esc(s.periods.trio12)+'"></label> '+
  '<label>3조 <input id="sjP2" value="'+esc(s.periods.trio3)+'"></label> '+
  '<label>스카치 <input id="sjP3" value="'+esc(s.periods.scotch)+'"></label> '+
  '<label>혼성 <input id="sjP4" value="'+esc(s.periods.mixed)+'"></label><br>'+
  '<button class="btn primary" id="sjSave">저장</button><p style="color:#666">'+(C.state.mode==='live'?'실제 DB(cms_tournaments)에 저장됩니다.':'미리보기 저장입니다. SQL 적용 후 실제 DB에 저장됩니다.')+'</p></div>':'');
 var open=document.getElementById('sjOpen');
 if(open)open.onclick=function(){document.getElementById('sjFrame').innerHTML='<iframe title="상주 운영" src="https://gosshek.github.io/Gosshek/" loading="lazy" style="width:100%;height:80vh;border:0"></iframe>';open.remove();};
 var sv=document.getElementById('sjSave');
 if(sv)sv.onclick=async function(){var v=function(id){return document.getElementById(id).value.trim();};
  try{await save({season:s.season,title:v('sjTitle'),date:v('sjDate'),venue:v('sjVenue'),guide:v('sjGuide'),status:s.status,
   clubs:v('sjClubs')?v('sjClubs').split(',').map(function(x){return x.trim();}).filter(Boolean):[],
   periods:{trio12:v('sjP1'),trio3:v('sjP2'),scotch:v('sjP3'),mixed:v('sjP4')}});C.toast('저장했습니다');render(main);}catch(e){C.toast('저장 실패: '+e.message);}};
}
C.views=C.views||{}; C.views.sangju=render;
})();
