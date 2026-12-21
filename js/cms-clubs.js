/* 클럽 관리: cms_clubs (기존 회원·명단 데이터와 분리, 이름만 관리) */
(function () {
  'use strict';
  var C = window.CMS;
  var DEFAULTS = ['임팩트','온누리','유니크','예스','핀플로우','나포리','브루클린','조이','허리케인','볼매','피닉스'];
  async function load() {
    try {
      var rows = await C.db.select('cms_clubs', { order: { col: 'sort_order', asc: true } });
      if (rows && rows.length) return rows;
    } catch (e) { /* SQL 02 적용 전: 기본 목록 표시 */ }
    return DEFAULTS.map(function (n, i) { return { id: 'default-' + i, name: n, sort_order: i + 1, is_active: true, _default: true }; });
  }
  C.clubs = { load: load, defaults: DEFAULTS.slice() };

  async function renderAdmin(root) {
    root.innerHTML = '<div class="admin-head"><h2>클럽 관리</h2>' +
      '<button class="btn primary small" id="clubAdd">+ 클럽 추가</button>' +
      '<p class="desc">클럽을 추가·수정하면 로그인 클럽 선택과 대회 설정에 쓰입니다. 클럽을 지워도 기존 회원·명단 기록은 지워지지 않습니다.</p></div>' +
      '<div class="card tight" id="clubList" style="padding:4px 16px"></div>';
    var clubs = await load();
    function draw() {
      var box = C.util.qs('#clubList', root);
      box.innerHTML = clubs.map(function (c, i) {
        return '<div class="menu-row" style="align-items:center"><span class="avatar" style="width:38px;height:38px;font-size:15px;background:var(--blue-soft);color:var(--blue)">🎳</span>' +
          '<div class="mgrow"><div class="mt">' + C.util.esc(c.name) + '</div><div class="ms">' + (c.is_active === false ? '숨김' : '사용 중') + (c._default ? ' · 기본 목록(SQL 적용 후 저장)' : '') + '</div></div>' +
          '<div class="acts" style="gap:6px"><button class="btn outline small" data-edit="' + i + '">수정</button>' +
          '<button class="btn outline small" data-toggle="' + i + '">' + (c.is_active === false ? '보이기' : '숨기기') + '</button>' +
          '<button class="text-btn danger" data-del="' + i + '">삭제</button></div></div>';
      }).join('') || '<div class="empty">클럽이 없습니다</div>';
      C.util.qsa('[data-edit]', box).forEach(function (b) { b.addEventListener('click', function () { openSheet(clubs[+b.getAttribute('data-edit')]); }); });
      C.util.qsa('[data-toggle]', box).forEach(function (b) { b.addEventListener('click', async function () {
        var c = clubs[+b.getAttribute('data-toggle')];
        try { await save(c, { is_active: c.is_active === false }); } catch (e) { C.toast('저장 실패: ' + e.message); }
      }); });
      C.util.qsa('[data-del]', box).forEach(function (b) { b.addEventListener('click', async function () {
        var c = clubs[+b.getAttribute('data-del')];
        if (!await C.confirm({ title: '클럽 삭제', message: c.name + ' 클럽을 목록에서 지울까요? 기존 회원·명단 기록은 그대로 남습니다.', confirmText: '삭제', danger: true })) return;
        try {
          if (!c._default) await C.db.remove('cms_clubs', c.id);
          clubs = clubs.filter(function (x) { return x !== c; }); draw(); C.toast('삭제했어요');
        } catch (e) { C.toast('삭제 실패: ' + e.message); }
      }); });
    }
    async function save(c, patch) {
      var row = Object.assign({}, c, patch); delete row._default;
      if (c._default || !c.id || String(c.id).indexOf('default-') === 0) {
        delete row.id;
        var made = await C.db.insert('cms_clubs', row);
        Object.assign(c, made); delete c._default;
      } else {
        await C.db.update('cms_clubs', c.id, patch); Object.assign(c, patch);
      }
      await C.audit('club_change', 'cms_clubs', c.id || c.name, patch);
      draw();
    }
    function openSheet(c) {
      var isNew = !c;
      var root2 = C.sheet({ title: isNew ? '클럽 추가' : '클럽 수정',
        body: '<div class="field"><label>클럽 이름</label><input class="input" id="clubName" value="' + C.util.esc(c ? c.name : '') + '" placeholder="예: 임팩트"></div>',
        footer: '<button type="button" class="btn primary" id="clubSave">저장</button>',
        onMount: function (bodyEl, sheetRoot) {
          C.util.qs('#clubSave', sheetRoot).addEventListener('click', async function () {
            var name = C.util.qs('#clubName', bodyEl).value.trim();
            if (!name) { C.toast('클럽 이름을 입력해 주세요'); return; }
            if (clubs.some(function (x) { return x !== c && x.name === name; })) { C.toast('같은 이름의 클럽이 있어요'); return; }
            try {
              if (isNew) { var made = await C.db.insert('cms_clubs', { name: name, sort_order: clubs.length + 1, is_active: true }); clubs.push(made); }
              else await save(c, { name: name });
              C.closeSheet(); draw(); C.toast('저장했어요');
            } catch (e) { C.toast('저장 실패: ' + e.message + ' (SQL 02 적용 확인)'); }
          });
        } });
      return root2;
    }
    draw();
    C.util.qs('#clubAdd', root).addEventListener('click', function () { openSheet(null); });
  }
  C.views.adminClubs = renderAdmin;
})();
