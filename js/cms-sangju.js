/* 상주대회 모듈: 협회 안에서 회차(시즌) 구조로 운영.
   - 2027 1분기: 준비중(날짜 미정, 접수 전). 설정은 cms_tournaments.config에 저장.
   - 2026 4분기: 종료·동결 기록. 기존 주소로만 연결하고 데이터는 건드리지 않는다.
   - 미리보기 모드에서는 실제 저장 없이 이 기기에만 임시 저장됨을 분명히 표시.
   저사양: 폴링 없음, 기존 화면 임베드는 눌렀을 때만 로드. */
(function () {
'use strict';
var C = window.CMS, KEY = 'cms-sangju-season-v1', DRAFT = 'cms-sangju-draft-v1';
var OLD_URL = 'https://gosshek.github.io/Gosshek/';
var DEFAULT = { season: '2027 1분기', title: '2027 1분기 상주연합대회', date: '', venue: '진우볼링장',
  status: '준비중', guide: '일시·장소·계좌는 관리자 설정에서 입력합니다.', clubs: [],
  periods: { trio12: '', trio3: '', scotch: '', mixed: '' } };

function normalize(s) {
  s = Object.assign({}, DEFAULT, s || {});
  s.periods = Object.assign({}, DEFAULT.periods, (s && s.periods) || {});
  if (!Array.isArray(s.clubs)) s.clubs = s.clubs ? String(s.clubs).split(',').map(function (x) { return x.trim(); }).filter(Boolean) : [];
  return s;
}
function loadLocal() {
  try { return normalize(JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { return normalize(null); }
}
var cache = null, rowId = null;
async function load() {
  if (C.state.mode !== 'live') return loadLocal();
  try {
    var rows = await C.db.select('cms_tournaments', { eq: { season: '2027-1' }, limit: 1 });
    if (rows && rows[0]) {
      rowId = rows[0].id;
      cache = normalize(Object.assign({}, rows[0].config || {}, {
        title: rows[0].title || DEFAULT.title,
        date: rows[0].event_date || '',
        venue: rows[0].venue || DEFAULT.venue,
        status: (rows[0].config && rows[0].config.status) || DEFAULT.status
      }));
      return cache;
    }
    return normalize(null); // live에서 행이 없으면 미리보기 임시값을 실제처럼 보여주지 않음
  } catch (e) { return cache || normalize(null); }
}
async function save(s) {
  if (C.state.mode !== 'live') {
    localStorage.setItem(KEY, JSON.stringify(s));
    cache = s;
    return;
  }
  var payload = { title: s.title, season: '2027-1', event_date: s.date, venue: s.venue,
    status: s.status === '접수중' ? 'open' : (s.status === '종료' ? 'finished' : 'draft'), config: s };
  if (rowId) await C.db.update('cms_tournaments', rowId, payload);
  else { var r = await C.db.insert('cms_tournaments', payload); rowId = r && r.id; }
  cache = s;
}
function esc(s) { return C.util.esc(s == null ? '' : String(s)); }
function periodRow(label, v) {
  return '<div class="check-row"><div class="ct">' + label + '</div>' +
    '<div style="font-size:13.5px;font-weight:700;color:' + (v ? 'var(--ink)' : 'var(--faint)') + '">' + (esc(v) || '미정') + '</div></div>';
}

async function render(main) {
  var s = await load();
  var can = !!(C.perms && C.perms.can && C.perms.can('tournament_manage'));
  var preview = C.state.mode !== 'live';
  var draft = null;
  try { draft = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch (e) { }
  var hasDraft = can && draft && JSON.stringify(normalize(draft)) !== JSON.stringify(normalize(s));

  main.innerHTML =
    '<div class="page-title">🎳 상주대회</div>' +
    '<p class="page-sub">2027 1분기 준비 · 2026 4분기 기록</p>' +
    (preview ? '<div class="note amber"><b>미리보기입니다.</b> 아래 설정은 실제 협회 홈페이지에 저장되지 않고 이 기기에만 임시 저장됩니다.</div>' : '') +

    '<div class="card">' +
    '<div style="display:flex;align-items:flex-start;gap:10px">' +
    '<div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:800;letter-spacing:-.02em">' + esc(s.title) + '</div>' +
    '<div style="font-size:13px;color:var(--sub);margin-top:5px;font-weight:600">일시 ' + (s.date ? esc(s.date) : '미정') + ' · ' + esc(s.venue) + '</div></div>' +
    '<span class="badge ' + (s.status === '접수중' ? 'amber' : 'gray') + '">' + esc(s.status) + '</span></div>' +
    '<div style="margin-top:12px;font-size:14px;line-height:1.65;white-space:pre-wrap;word-break:break-word">' + esc(s.guide) + '</div>' +
    (s.clubs.length ? '<div class="chips" style="margin:12px 0 0">' + s.clubs.map(function (c) {
      return '<span class="tag blue" style="font-size:12px;padding:4px 8px">' + esc(c) + '</span>';
    }).join('') + '</div>' : '') +
    '<div style="margin-top:10px">' +
    periodRow('3인조 1·2조 접수', s.periods.trio12) +
    periodRow('3인조 3조 접수', s.periods.trio3) +
    periodRow('2인조 스카치 접수', s.periods.scotch) +
    periodRow('혼성 나인핀 접수', s.periods.mixed) +
    '</div>' +
    (s.status !== '접수중' ? '<div class="note gray" style="margin:12px 0 0">아직 접수 전입니다. 날짜가 정해지면 공지사항으로 알려 드립니다.</div>' : '') +
    '</div>' +

    '<div class="section-head"><h2>2026 4분기 기록</h2><span class="side muted">종료 · 보관</span></div>' +
    '<div class="card">' +
    '<p style="font-size:13.5px;color:var(--sub);font-weight:600;line-height:1.6">끝난 4분기 대회 명단·순위 기록입니다. 2027 1분기 접수 화면이 아니니, 기록 확인용으로만 열어 주세요.</p>' +
    '<div class="btn-row" style="margin-top:12px;flex-wrap:wrap">' +
    '<button type="button" class="btn outline small" id="sjOpen">기록 화면 열기</button>' +
    '<a class="btn outline small" href="' + OLD_URL + '" target="_blank" rel="noopener">새 창으로 보기</a>' +
    '<a class="btn outline small" href="' + OLD_URL + '?display=1" target="_blank" rel="noopener">스코어보드</a>' +
    '</div><div id="sjFrame"></div></div>' +

    (can ?
      '<div class="section-head"><h2>관리자 설정</h2><span class="side muted">요강 · 클럽 · 접수 기간</span></div>' +
      '<div class="card">' +
      (preview ? '<div class="note amber">미리보기 저장입니다. 실제 저장은 SQL 적용 후 됩니다. 지금 입력한 값은 이 기기에만 남습니다.</div>' : '') +
      (hasDraft ? '<div class="note">저장하지 않은 임시 입력이 있습니다. <button type="button" class="link-btn" id="sjDraftLoad">불러오기</button> · <button type="button" class="link-btn" id="sjDraftDrop">버리기</button></div>' : '') +
      '<div class="field"><label for="sjTitle">대회명</label><input class="input" id="sjTitle" maxlength="60" value="' + esc(s.title) + '"></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="sjStatus">상태</label><select class="input" id="sjStatus">' +
      ['준비중', '접수중', '종료'].map(function (v) {
        return '<option' + (v === s.status ? ' selected' : '') + '>' + v + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label for="sjDate">일시</label><input class="input" id="sjDate" value="' + esc(s.date) + '" placeholder="예: 2027-03-15 09:30"></div>' +
      '<div class="field"><label for="sjVenue">장소</label><input class="input" id="sjVenue" value="' + esc(s.venue) + '"></div>' +
      '<div class="field"><label for="sjClubs">클럽 목록 (쉼표로 구분)</label><input class="input" id="sjClubs" value="' + esc(s.clubs.join(', ')) + '" placeholder="임팩트, 온누리, …"></div>' +
      '</div>' +
      '<div class="field"><label for="sjGuide">경기요강</label><textarea class="input" id="sjGuide" rows="4">' + esc(s.guide) + '</textarea></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="sjP1">접수 · 3인조 1·2조</label><input class="input" id="sjP1" value="' + esc(s.periods.trio12) + '" placeholder="예: 2/1 ~ 2/10"></div>' +
      '<div class="field"><label for="sjP2">접수 · 3인조 3조</label><input class="input" id="sjP2" value="' + esc(s.periods.trio3) + '"></div>' +
      '<div class="field"><label for="sjP3">접수 · 스카치</label><input class="input" id="sjP3" value="' + esc(s.periods.scotch) + '"></div>' +
      '<div class="field"><label for="sjP4">접수 · 혼성</label><input class="input" id="sjP4" value="' + esc(s.periods.mixed) + '"></div>' +
      '</div>' +
      '<button type="button" class="btn primary block" id="sjSave">' + (preview ? '미리보기로 임시 저장' : '저장') + '</button>' +
      '<p class="hint" style="margin-top:8px">입력 중인 내용은 이 기기에 자동 임시저장됩니다.</p>' +
      '</div>' : '');

  var open = document.getElementById('sjOpen');
  if (open) open.onclick = function () {
    var frame = document.getElementById('sjFrame');
    frame.innerHTML =
      '<div style="display:flex;justify-content:flex-end;margin:12px 0 8px">' +
      '<button type="button" class="btn outline small" id="sjClose">기록 화면 닫기</button></div>' +
      '<iframe title="2026 4분기 상주대회 기록" src="' + OLD_URL + '" loading="lazy" ' +
      'style="width:100%;height:78dvh;border:1px solid var(--line);border-radius:14px;background:#fff"></iframe>';
    open.hidden = true;
    document.getElementById('sjClose').onclick = function () { frame.innerHTML = ''; open.hidden = false; };
  };

  if (!can) return;
  function readForm() {
    var v = function (id) { return document.getElementById(id).value.trim(); };
    return normalize({
      season: s.season, title: v('sjTitle'), date: v('sjDate'), venue: v('sjVenue'),
      guide: document.getElementById('sjGuide').value, status: v('sjStatus'),
      clubs: v('sjClubs') ? v('sjClubs').split(',').map(function (x) { return x.trim(); }).filter(Boolean) : [],
      periods: { trio12: v('sjP1'), trio3: v('sjP2'), scotch: v('sjP3'), mixed: v('sjP4') }
    });
  }
  ['sjTitle', 'sjStatus', 'sjDate', 'sjVenue', 'sjClubs', 'sjGuide', 'sjP1', 'sjP2', 'sjP3', 'sjP4'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', function () {
      try { localStorage.setItem(DRAFT, JSON.stringify(readForm())); } catch (e) { }
    });
  });
  var dl = document.getElementById('sjDraftLoad');
  if (dl) dl.onclick = function () {
    var d = normalize(draft);
    var set = function (id, val) { document.getElementById(id).value = val || ''; };
    set('sjTitle', d.title); set('sjStatus', d.status); set('sjDate', d.date); set('sjVenue', d.venue);
    set('sjClubs', d.clubs.join(', ')); set('sjGuide', d.guide);
    set('sjP1', d.periods.trio12); set('sjP2', d.periods.trio3); set('sjP3', d.periods.scotch); set('sjP4', d.periods.mixed);
    dl.parentNode.textContent = '임시 입력을 불러왔습니다. 확인 후 저장해 주세요.';
  };
  var dd = document.getElementById('sjDraftDrop');
  if (dd) dd.onclick = async function () {
    if (!(await C.confirm({ title: '임시 입력 버리기', message: '저장하지 않은 임시 입력을 버릴까요?', confirmText: '버리기', danger: true }))) return;
    try { localStorage.removeItem(DRAFT); } catch (e) { }
    render(main);
  };
  document.getElementById('sjSave').onclick = async function () {
    var btn = this, next = readForm();
    if (!next.title) { C.toast('대회명을 입력해 주세요'); return; }
    btn.disabled = true; btn.textContent = '저장 중…';
    try {
      await save(next);
      try { localStorage.removeItem(DRAFT); } catch (e) { }
      C.toast(preview ? '미리보기로 임시 저장했어요 (실제 저장 안 됨)' : '저장했습니다');
      render(main);
    } catch (e) {
      btn.disabled = false; btn.textContent = preview ? '미리보기로 임시 저장' : '저장';
      C.toast('저장 실패: ' + e.message + ' (입력 내용은 임시저장돼 있습니다)');
    }
  };
}
C.views = C.views || {};
C.views.sangju = render;
})();
