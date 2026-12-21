/* 통합 대회 모듈: 접수·레인·점수·전광판·결과가 같은 엔트리 ID를 본다.
   이름은 저장 복사본이 아니라 cms_players(영구) 또는 엔트리 표시이름에서 매번 읽는다.
   그래서 한 곳에서 이름을 고치면 모든 화면이 같이 바뀐다. */
(function () {
'use strict';
var C = window.CMS || {};
var EVENTS = [
  { key: 'trio12', label: '3인조 1·2조', size: 3 },
  { key: 'trio3', label: '3인조 3조', size: 3 },
  { key: 'scotch', label: '2인조 스카치', size: 2 },
  { key: 'mixed', label: '혼성 나인핀', size: 1 }
];
var DEFAULT_CFG = { games: { trio12: 2, trio3: 2, scotch: 2, mixed: 2 },
  clubMinus: {}, tieRule: 'handicap', boardPublic: true, lanes: 24 };
var store = { ready: false, error: '', tournament: null, cfg: null,
  clubs: [], players: [], entries: [], lanes: [], scores: [] };

function esc(s) { return C.util && C.util.esc ? C.util.esc(String(s == null ? '' : s))
  : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
  : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2); }
function cfg() {
  var c = Object.assign({}, DEFAULT_CFG, (store.tournament && store.tournament.config) || {});
  c.games = Object.assign({}, DEFAULT_CFG.games, c.games || {});
  return c;
}
function gamesFor(ev) { return Math.max(1, Math.min(4, Number(cfg().games[ev]) || 2)); }
function clubName(id) { var c = store.clubs.filter(function (x) { return x.id === id; })[0]; return c ? c.name : ''; }
function playerOf(e) { return store.players.filter(function (p) { return p.id === e.player_id; })[0] || {}; }
/* 표시 이름/클럽: 이번 대회 값이 있으면 그것, 없으면 영구 선수 값. 복사본이 아니다. */
function dispName(e) { return e.display_name || playerOf(e).name || '(이름 없음)'; }
function dispClub(e) { return clubName(e.club_id || playerOf(e).club_id); }
function scoreOf(entryId, game) {
  var s = store.scores.filter(function (x) { return x.entry_id === entryId && Number(x.game_no) === game; })[0];
  return s && s.raw_score != null ? Number(s.raw_score) : null;
}
function laneOf(ev, game, teamKey) {
  var l = store.lanes.filter(function (x) {
    return x.event_key === ev && Number(x.game_no) === game && x.team_key === teamKey; })[0];
  return l ? Number(l.lane_no) : null;
}
/* 팀 계산: 플러스 핸디 게임당, 마이너스(개인/클럽 중 큰 것)는 마지막 게임 입력 후 1회. */
function calcTeam(ev, entries) {
  var games = gamesFor(ev), per = [], entered = false, i;
  for (i = 0; i < games; i++) per.push({ raw: 0, hc: 0, n: 0 });
  var manualMinus = 0;
  entries.forEach(function (e) {
    var hc = Number(e.handicap) || 0;
    if (hc < 0) manualMinus = Math.min(manualMinus, hc);
    for (var g = 1; g <= games; g++) {
      var v = scoreOf(e.id, g);
      if (v == null) continue;
      per[g - 1].raw += v; per[g - 1].n++;
      if (hc > 0) per[g - 1].hc += hc;
      entered = true;
    }
  });
  var clubMinus = 0, cm = cfg().clubMinus || {};
  entries.forEach(function (e) {
    var rule = cm[dispClub(e)];
    if (rule && (!rule.events || rule.events.indexOf(ev) >= 0))
      clubMinus = Math.min(clubMinus, Number(rule.value) || 0);
  });
  var minus = Math.min(manualMinus, clubMinus);
  var minusApplied = (minus < 0 && per[games - 1].n > 0) ? minus : 0;
  var raw = 0, hcPlus = 0, hi = 0;
  per.forEach(function (p) { raw += p.raw; hcPlus += p.hc; if (p.n) hi = Math.max(hi, p.raw); });
  return { per: per, raw: raw, hcPlus: hcPlus, minus: minusApplied,
    total: raw + hcPlus + minusApplied, hc: hcPlus + minusApplied,
    entered: entered, hi: hi, games: games };
}
function teams(ev) {
  var map = {}, order = [];
  store.entries.filter(function (e) { return e.event_key === ev && e.status !== 'cancelled'; })
    .sort(function (a, b) { return (a.sort_order - b.sort_order) || (a.slot - b.slot); })
    .forEach(function (e) {
      if (!map[e.team_key]) { map[e.team_key] = { team_key: e.team_key, group: e.group_no, entries: [] }; order.push(map[e.team_key]); }
      map[e.team_key].entries.push(e);
    });
  order.forEach(function (t) { t.calc = calcTeam(ev, t.entries); });
  return order;
}
function ranked(ev) {
  var list = teams(ev).slice();
  list.sort(function (a, b) {
    if (a.calc.entered !== b.calc.entered) return a.calc.entered ? -1 : 1;
    if (a.calc.entered && b.calc.total !== a.calc.total) return b.calc.total - a.calc.total;
    if (a.calc.entered) {
      var rule = cfg().tieRule;
      if (rule !== 'shared') {
        var dh = a.calc.hc - b.calc.hc, dhi = b.calc.hi - a.calc.hi;
        var d = rule === 'high' ? (dhi || dh) : (dh || dhi);
        if (d) return d;
      }
    }
    return 0;
  });
  var rank = 0, last = null;
  list.forEach(function (t, i) {
    if (!t.calc.entered) { t.rank = null; return; }
    if (!last || t.calc.total !== last.calc.total ||
        (cfg().tieRule !== 'shared' && (t.calc.hc !== last.calc.hc || t.calc.hi !== last.calc.hi))) rank = i + 1;
    t.rank = rank; last = t;
  });
  return list;
}
/* 통일 검색: 공백 무시 + 초성. 입력칸은 다시 그리지 않아 한글 조합이 안 끊긴다. */
var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
function norm(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
function choseong(s) {
  return String(s || '').split('').map(function (ch) {
    var c = ch.charCodeAt(0) - 0xAC00;
    return (c >= 0 && c < 11172) ? CHO[Math.floor(c / 588)] : ch;
  }).join('');
}
function match(q, texts) {
  q = norm(q); if (!q) return true;
  return texts.some(function (t) { return norm(t).indexOf(q) >= 0 || norm(choseong(t)).indexOf(q) >= 0; });
}
function searchBox(id, ph) {
  return '<div class="field" style="margin:0 0 12px"><input class="input" id="' + id +
    '" placeholder="' + esc(ph || '이름·클럽 검색 (적자마자 자동)') + '" autocomplete="off" ' +
    'style="min-height:56px;font-size:17px"></div><div id="' + id + 'List"></div>';
}
function bindSearch(id, renderList) {
  var el = document.getElementById(id), timer = null;
  if (!el) return;
  renderList('');
  el.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () { renderList(el.value); }, 120);
  });
}

async function load() {
  store.error = '';
  try {
    var tours = await C.db.select('cms_tournaments', {});
    store.tournament = (tours || []).filter(function (t) { return t.status !== 'finished'; })[0] || (tours || [])[0] || null;
    if (!store.tournament) throw new Error('대회가 없습니다. 관리자 대회 설정에서 먼저 만드세요.');
    var tid = store.tournament.id;
    var res = await Promise.all([
      C.db.select('cms_clubs', {}), C.db.select('cms_players', {}),
      C.db.select('cms_tournament_entries', { eq: { tournament_id: tid } }),
      C.db.select('cms_lane_assignments', { eq: { tournament_id: tid } }),
      C.db.select('cms_scores', {})
    ]);
    store.clubs = res[0] || []; store.players = res[1] || [];
    store.entries = res[2] || []; store.lanes = res[3] || [];
    var ids = {}; store.entries.forEach(function (e) { ids[e.id] = 1; });
    store.scores = (res[4] || []).filter(function (s) { return ids[s.entry_id]; });
    store.ready = true;
  } catch (e) {
    store.ready = false;
    store.error = '통합 대회 표가 아직 없습니다. Supabase에서 03_unified_tournament.sql을 실행해야 실제 저장이 됩니다. (' + e.message + ')';
  }
  return store;
}
function can(p) { return !!(C.perms && C.perms.can && C.perms.can(p)); }
function head(title, sub) {
  return '<div class="page-title">' + esc(title) + '</div><p class="page-sub">' + esc(sub || '') + '</p>' +
    (store.error ? '<div class="note amber"><b>저장 안 됨.</b> ' + esc(store.error) + '</div>' : '');
}
function evTabs(cur, base) {
  return '<div class="chips" style="margin:0 0 12px">' + EVENTS.map(function (e) {
    return '<button type="button" class="tag ' + (e.key === cur ? 'blue' : '') +
      '" data-ev="' + e.key + '" style="min-height:44px;padding:8px 14px;font-size:15px">' + e.label + '</button>';
  }).join('') + '</div>';
}
function bindEv(main, base) {
  main.querySelectorAll('[data-ev]').forEach(function (b) {
    b.addEventListener('click', function () { location.hash = base + '?ev=' + b.getAttribute('data-ev'); });
  });
}
function teamLabel(t) {
  var clubs = t.entries.map(dispClub).filter(Boolean);
  return (clubs[0] || '') + (t.group ? ' ' + t.group + '조' : '');
}

/* ---- 참가 접수 관리 ---- */
async function viewEntries(main, q) {
  await load();
  var ev = q.ev || 'trio12';
  main.innerHTML = head('참가 접수 관리', '여기서 확정하면 점수·레인·전광판에 바로 나타난다') +
    evTabs(ev, '#/t/entries') + searchBox('enSearch') +
    (can('roster_manage') ? '<div class="card"><div style="font-weight:800;margin-bottom:8px">선수 추가</div>' +
      '<div class="form-grid"><div class="field"><label>이름</label><input class="input" id="enName"></div>' +
      '<div class="field"><label>클럽</label><select class="input" id="enClub"><option value="">선택</option>' +
      store.clubs.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>조</label><input class="input" id="enGroup" type="number" value="1" min="1"></div>' +
      '<div class="field"><label>핸디(게임당)</label><input class="input" id="enHc" type="number" value="0"></div></div>' +
      '<button class="btn primary block" id="enAdd">＋ 접수 확정</button>' +
      '<p class="hint">같은 이름이 이미 있으면 그 선수로 연결된다. 동명이인은 목록에서 골라라.</p></div>' : '');
  bindEv(main, '#/t/entries');
  bindSearch('enSearch', function (query) {
    var list = store.entries.filter(function (e) {
      return e.event_key === ev && match(query, [dispName(e), dispClub(e)]);
    }).sort(function (a, b) { return a.sort_order - b.sort_order; });
    document.getElementById('enSearchList').innerHTML =
      '<p class="hint">' + list.length + '명</p>' + list.map(function (e) {
        return '<div class="card" style="padding:12px 16px;margin-bottom:8px;display:flex;gap:10px;align-items:center">' +
          '<div style="flex:1"><b style="font-size:17px">' + esc(dispName(e)) + '</b> ' +
          '<span class="tag blue">' + esc(dispClub(e)) + '</span> <span class="tag">' + e.group_no + '조</span>' +
          (Number(e.handicap) ? ' <span class="tag">핸디 ' + (e.handicap > 0 ? '+' : '') + e.handicap + '</span>' : '') + '</div>' +
          (can('roster_manage') ? '<button class="btn outline small" data-rename="' + e.id + '">이름 수정</button>' : '') + '</div>';
      }).join('');
    main.querySelectorAll('[data-rename]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var e = store.entries.filter(function (x) { return x.id === b.getAttribute('data-rename'); })[0];
        var name = window.prompt('이름 수정 (모든 화면에 같이 반영)', dispName(e));
        if (!name || name === dispName(e)) return;
        var scope = window.confirm('확인 = 영구 선수 이름까지 수정\n취소 = 이번 대회 표시 이름만 수정');
        try {
          if (scope) await C.db.update('cms_players', e.player_id, { name: name });
          else await C.db.update('cms_tournament_entries', e.id, { display_name: name });
          C.toast('수정했습니다. 점수·전광판에도 같이 반영됩니다.');
          viewEntries(main, q);
        } catch (err) { C.toast('저장 실패: ' + err.message); }
      });
    });
  });
  var add = document.getElementById('enAdd');
  if (add) add.addEventListener('click', async function () {
    var name = document.getElementById('enName').value.trim();
    var clubId = document.getElementById('enClub').value || null;
    if (!name) { C.toast('이름을 입력해 주세요'); return; }
    add.disabled = true;
    try {
      var same = store.players.filter(function (p) { return p.name === name && (p.club_id || null) === clubId; });
      var player = same[0];
      if (!player) player = await C.db.insert('cms_players', { name: name, club_id: clubId });
      var size = EVENTS.filter(function (x) { return x.key === ev; })[0].size;
      var group = Number(document.getElementById('enGroup').value) || 1;
      var open = teams(ev).filter(function (t) { return t.group === group && t.entries.length < size; })[0];
      await C.db.insert('cms_tournament_entries', {
        tournament_id: store.tournament.id, player_id: player.id, event_key: ev, group_no: group,
        team_key: open ? open.team_key : uid(), slot: open ? open.entries.length + 1 : 1,
        handicap: Number(document.getElementById('enHc').value) || 0, status: 'confirmed',
        sort_order: store.entries.length + 1 });
      C.toast('접수 확정. 점수 화면에 바로 나타납니다.');
      viewEntries(main, q);
    } catch (err) { add.disabled = false; C.toast('저장 실패: ' + err.message); }
  });
}

/* ---- 레인 배정 ---- */
async function viewLanes(main, q) {
  await load();
  var ev = q.ev || 'trio12', game = Number(q.game) || 1;
  var list = teams(ev);
  main.innerHTML = head('레인 배정 관리', '게임마다 따로 배정한다. 레인을 바꿔도 점수는 안 움직인다') +
    evTabs(ev, '#/t/lanes') +
    '<div class="chips" style="margin:0 0 12px">' + Array.from({ length: gamesFor(ev) }, function (_, i) {
      return '<button class="tag ' + (game === i + 1 ? 'blue' : '') + '" data-game="' + (i + 1) +
        '" style="min-height:44px;padding:8px 14px">' + (i + 1) + '게임</button>';
    }).join('') + '</div>' + searchBox('lnSearch') +
    (can('tournament_manage') ? '<button class="btn primary block" id="lnRandom" style="margin-bottom:12px">🎲 랜덤 배정 후 고정</button>' : '');
  bindEv(main, '#/t/lanes');
  main.querySelectorAll('[data-game]').forEach(function (b) {
    b.addEventListener('click', function () { location.hash = '#/t/lanes?ev=' + ev + '&game=' + b.getAttribute('data-game'); });
  });
  bindSearch('lnSearch', function (query) {
    document.getElementById('lnSearchList').innerHTML = list.filter(function (t) {
      return t.entries.some(function (e) { return match(query, [dispName(e), dispClub(e)]); });
    }).map(function (t) {
      return '<div class="card" style="padding:12px 16px;margin-bottom:8px;display:flex;align-items:center;gap:10px">' +
        '<b style="font-size:20px;min-width:64px">' + (laneOf(ev, game, t.team_key) || '-') + '레인</b>' +
        '<div style="flex:1"><b>' + esc(teamLabel(t)) + '</b><div style="color:var(--sub);font-size:13px">' +
        t.entries.map(dispName).map(esc).join(' · ') + '</div></div></div>';
    }).join('');
  });
  var rnd = document.getElementById('lnRandom');
  if (rnd) rnd.addEventListener('click', async function () {
    var lanes = Array.from({ length: cfg().lanes || 24 }, function (_, i) { return i + 1; })
      .sort(function () { return Math.random() - 0.5; });
    rnd.disabled = true;
    try {
      for (var i = 0; i < list.length; i++) {
        await C.db.upsert('cms_lane_assignments', {
          tournament_id: store.tournament.id, event_key: ev, game_no: game,
          team_key: list[i].team_key, lane_no: lanes[i % lanes.length] },
          'tournament_id,event_key,game_no,team_key');
      }
      C.toast(game + '게임 레인 고정했습니다.');
      viewLanes(main, q);
    } catch (err) { rnd.disabled = false; C.toast('저장 실패: ' + err.message); }
  });
}

/* ---- 점수 입력 (레인 순서 고정, 순위와 무관) ---- */
async function viewScores(main, q) {
  await load();
  var ev = q.ev || 'trio12', game = Number(q.game) || 1;
  var list = teams(ev).slice().sort(function (a, b) {
    return (laneOf(ev, game, a.team_key) || 999) - (laneOf(ev, game, b.team_key) || 999);
  });
  main.innerHTML = head('점수 입력 관리', game + '게임 · 레인 순서대로 · 순위가 바뀌어도 순서는 그대로') +
    evTabs(ev, '#/t/scores') +
    '<div class="chips" style="margin:0 0 12px">' + Array.from({ length: gamesFor(ev) }, function (_, i) {
      return '<button class="tag ' + (game === i + 1 ? 'blue' : '') + '" data-game="' + (i + 1) +
        '" style="min-height:44px;padding:8px 14px">' + (i + 1) + '게임</button>';
    }).join('') + '</div>' + searchBox('scSearch') +
    '<button class="btn primary block" id="scSave">💾 저장 (전광판 바로 반영)</button><p class="hint" id="scState"></p>';
  bindEv(main, '#/t/scores');
  main.querySelectorAll('[data-game]').forEach(function (b) {
    b.addEventListener('click', function () { location.hash = '#/t/scores?ev=' + ev + '&game=' + b.getAttribute('data-game'); });
  });
  bindSearch('scSearch', function (query) {
    document.getElementById('scSearchList').innerHTML = list.filter(function (t) {
      return t.entries.some(function (e) { return match(query, [dispName(e), dispClub(e)]); });
    }).map(function (t) {
      return '<div class="card" style="margin-bottom:10px"><b>' + (laneOf(ev, game, t.team_key) || '-') +
        '레인 · ' + esc(teamLabel(t)) + '</b>' + t.entries.map(function (e) {
          var v = scoreOf(e.id, game);
          return '<div style="display:flex;align-items:center;gap:10px;margin-top:8px">' +
            '<div style="flex:1;font-size:17px"><b>' + esc(dispName(e)) + '</b>' +
            (Number(e.handicap) ? ' <small style="color:var(--sub)">핸디 ' + (e.handicap > 0 ? '+' : '') + e.handicap + '</small>' : '') + '</div>' +
            '<input class="input sc-in" data-entry="' + e.id + '" type="number" inputmode="numeric" ' +
            'style="width:110px;min-height:56px;font-size:20px;text-align:center" value="' + (v == null ? '' : v) + '"></div>';
        }).join('') + '</div>';
    }).join('');
    main.querySelectorAll('.sc-in').forEach(function (inp, idx, all) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && all[idx + 1]) { e.preventDefault(); all[idx + 1].focus(); all[idx + 1].select(); }
      });
      inp.addEventListener('input', function () {
        document.getElementById('scState').textContent = '저장 안 된 점수가 있습니다.';
      });
    });
  });
  document.getElementById('scSave').addEventListener('click', async function () {
    if (!can('score_input') && !can('tournament_manage')) { C.toast('점수 입력 권한이 없습니다'); return; }
    var btn = this; btn.disabled = true;
    try {
      var inputs = main.querySelectorAll('.sc-in');
      for (var i = 0; i < inputs.length; i++) {
        var v = inputs[i].value.trim();
        await C.db.upsert('cms_scores', { entry_id: inputs[i].getAttribute('data-entry'),
          game_no: game, raw_score: v === '' ? null : Number(v) }, 'entry_id,game_no');
      }
      document.getElementById('scState').textContent = '저장 완료 · 전광판 반영됨';
      C.toast('저장했습니다.');
    } catch (err) { C.toast('저장 실패: ' + err.message); }
    btn.disabled = false;
  });
}

/* ---- 전광판 / 결과 (같은 계산) ---- */
function boardHtml(ev, title) {
  var games = gamesFor(ev);
  return '<div class="card"><div style="font-size:18px;font-weight:800;margin-bottom:10px">' + esc(title) + '</div>' +
    ranked(ev).map(function (t) {
      return '<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)">' +
        '<b style="font-size:24px;min-width:44px;text-align:center">' + (t.rank || '-') + '</b>' +
        '<div style="flex:1"><b style="font-size:17px">' + esc(teamLabel(t)) + '</b>' +
        '<div style="color:var(--sub);font-size:13px">' + t.entries.map(function (e) {
          return esc(dispName(e)) + (Number(e.handicap) ? ' (' + (e.handicap > 0 ? '+' : '') + e.handicap + ')' : '');
        }).join(' · ') + '</div>' +
        '<div style="font-size:13px">' + t.calc.per.map(function (p, i) {
          return (i + 1) + '게임 ' + (p.n ? p.raw + (p.hc ? '+' + p.hc : '') : '-');
        }).join(' · ') + (t.calc.minus ? ' · 마이너스 ' + t.calc.minus : '') + '</div></div>' +
        '<b style="font-size:24px">' + (t.calc.entered ? t.calc.total : '-') + '</b></div>';
    }).join('') + '<p class="hint">총점 = 실제 점수 + 핸디(게임당)' +
    (games > 1 ? ' · 마이너스는 마지막 게임에서 한 번만' : '') + '</p></div>';
}
async function viewBoard(main, q) {
  await load();
  if (!cfg().boardPublic && !can('score_input')) {
    main.innerHTML = head('실시간 전광판', '아직 공개 전입니다'); return;
  }
  var ev = q.ev || 'trio12';
  main.innerHTML = head('실시간 전광판', '점수를 저장하면 바로 반영된다') + evTabs(ev, '#/t/board') +
    boardHtml(ev, EVENTS.filter(function (e) { return e.key === ev; })[0].label);
  bindEv(main, '#/t/board');
}
async function viewResults(main, q) {
  await load();
  main.innerHTML = head('대회 결과', '전광판과 같은 데이터·같은 계산') +
    EVENTS.map(function (e) { return boardHtml(e.key, e.label); }).join('');
}
/* ---- 대회 설정 (게임 수 등, 한 곳에서 바꾸면 전부 반영) ---- */
async function viewSettings(main, q) {
  await load();
  var c = cfg();
  main.innerHTML = head('대회 설정', '여기서 바꾸면 점수 입력·전광판·총점이 같이 바뀐다') +
    '<div class="card">' + EVENTS.map(function (e) {
      return '<div class="field"><label>' + e.label + ' 게임 수</label>' +
        '<select class="input" id="gs-' + e.key + '">' + [1, 2, 3, 4].map(function (n) {
          return '<option value="' + n + '"' + (gamesFor(e.key) === n ? ' selected' : '') + '>' + n + '게임</option>';
        }).join('') + '</select></div>';
    }).join('') +
    '<div class="field"><label>동점 규칙</label><select class="input" id="gsTie">' +
    [['handicap', '핸디 적은 쪽 → 단판 하이'], ['high', '단판 하이 → 핸디 적은 쪽'], ['shared', '공동 순위']]
      .map(function (o) { return '<option value="' + o[0] + '"' + (c.tieRule === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
    '</select></div>' +
    '<div class="field"><label>전광판 공개</label><select class="input" id="gsPublic">' +
    '<option value="1"' + (c.boardPublic ? ' selected' : '') + '>공개</option>' +
    '<option value="0"' + (!c.boardPublic ? ' selected' : '') + '>관리자 전용</option></select></div>' +
    '<button class="btn primary block" id="gsSave">저장</button></div>' +
    '<div class="card"><b>관리자 메뉴</b><div class="btn-row" style="flex-wrap:wrap;margin-top:10px">' +
    [['#/t/entries', '참가 접수'], ['#/t/lanes', '레인 배정'], ['#/t/scores', '점수 입력'],
     ['#/t/board', '실시간 전광판'], ['#/t/results', '대회 결과']]
      .map(function (x) { return '<a class="btn outline small" href="' + x[0] + '">' + x[1] + '</a>'; }).join('') +
    '</div></div>';
  document.getElementById('gsSave').addEventListener('click', async function () {
    if (!can('tournament_manage')) { C.toast('대회 관리 권한이 없습니다'); return; }
    var next = Object.assign({}, store.tournament.config || {}, {
      games: {}, tieRule: document.getElementById('gsTie').value,
      boardPublic: document.getElementById('gsPublic').value === '1' });
    EVENTS.forEach(function (e) { next.games[e.key] = Number(document.getElementById('gs-' + e.key).value); });
    try {
      await C.db.update('cms_tournaments', store.tournament.id, { config: next });
      C.toast('저장했습니다. 점수·전광판에 바로 반영됩니다.');
      viewSettings(main, q);
    } catch (err) { C.toast('저장 실패: ' + err.message); }
  });
}
/* ---- 메인 핵심 메뉴 주입 (관리자 화면처럼 만들지 않음) ---- */
function injectHome() {
  if ((location.hash || '#/home') !== '#/home') return;
  var main = document.getElementById('main');
  if (!main || document.getElementById('coreMenu')) return;
  var box = document.createElement('div');
  box.id = 'coreMenu';
  box.innerHTML = '<a href="#/t/entries" class="btn primary block" ' +
    'style="min-height:64px;font-size:20px;display:flex;align-items:center;justify-content:center;margin-bottom:10px">🎳 대회 참가 신청</a>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">' +
    [['#/sangju', '📅 대회 일정'], ['#/t/board', '📺 실시간 전광판'],
     ['#/t/results', '🏆 대회 결과'], ['#/board/11111111-1111-1111-1111-111111111111', '📢 협회 공지사항']]
      .map(function (x) { return '<a class="btn outline" href="' + x[0] +
        '" style="min-height:56px;display:flex;align-items:center;justify-content:center;font-size:16px">' + x[1] + '</a>'; }).join('') +
    '</div>';
  main.insertBefore(box, main.firstChild);
}
var VIEWS = { entries: viewEntries, lanes: viewLanes, scores: viewScores,
  board: viewBoard, results: viewResults, settings: viewSettings };
function route() {
  var h = location.hash || '';
  var m = h.match(/^#\/t\/(\w+)(?:\?(.*))?$/);
  if (!m || !VIEWS[m[1]]) { setTimeout(injectHome, 350); return; }
  var q = {};
  (m[2] || '').split('&').forEach(function (kv) {
    var i = kv.indexOf('='); if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  setTimeout(function () { VIEWS[m[1]](document.getElementById('main'), q); }, 60);
}
window.addEventListener('hashchange', route);
document.addEventListener('DOMContentLoaded', function () { setTimeout(route, 500); });
window.CMS_TOURNAMENT = { calcTeam: calcTeam, match: match, store: store, load: load, EVENTS: EVENTS };
})();
