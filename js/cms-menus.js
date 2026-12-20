/* =========================================================================
 * 동적 메뉴 관리 (js/cms-menus.js)
 * - 메뉴 추가/수정/삭제, 상·하위 메뉴, 드래그·화살표 순서 변경
 * - 모바일/PC 별도 노출, 공개/회원/등급 접근 설정, 아이콘 선택
 * - 저장 즉시 헤더·하단 내비게이션에 반영 (CMS.layout.load → bus 'layout')
 * ========================================================================= */
(function () {
  'use strict';
  var C = window.CMS;

  var LINK_LABELS = { home: '홈', board: '게시판', tournament: '대회', sangju: '상주대회', page: '페이지', url: '외부 링크' };
  var DEVICE_LABELS = { all: '전체', mobile: '모바일', pc: 'PC' };
  var ACCESS_LABELS = { public: '공개', member: '회원', roles: '등급 지정' };
  var ICONS = ['🏠', '🏆', '📢', '💬', '📸', '📁', '📋', '📝', '🏅', '📺', '🎳', '🥇', '🗓️', '📊',
    '👥', '🔑', '⚙️', '📌', '🔔', '💡', '🎉', '🎯', '🧾', '🖼️', '📰', '☎️', '📍', '🔗', '⭐', '❤️',
    '🙂', '🛠️', '📦', '🎬', '🎵', '🧮'];

  function all() { return (C.state.menus || []).slice().sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); }); }
  function childrenOf(pid) { return all().filter(function (m) { return (m.parent_id || null) === (pid || null); }); }
  function byId(id) { return all().filter(function (m) { return String(m.id) === String(id); })[0] || null; }
  function boardTitle(id) {
    var b = (C.state.boards || []).filter(function (x) { return String(x.id) === String(id); })[0];
    return b ? b.title : '';
  }
  function tournamentTitle(id) {
    var t = (C.state.tournaments || []).filter(function (x) { return String(x.id) === String(id); })[0];
    return t ? t.title : '';
  }

  function resolveLink(m) {
    if (!m) return '#/home';
    switch (m.link_type) {
      case 'home': return '#/home';
      case 'board': return '#/board/' + (m.target_id || '');
      case 'sangju': return '#/sangju';
      case 'tournament': return '#/tournament' + (m.target_id ? '?t=' + encodeURIComponent(m.target_id) : '');
      case 'page': return '#/page/' + (m.target_id || m.id);
      case 'url': return m.target_id || '#/home';
      default: return '#/home';
    }
  }
  function targetLabel(m) {
    if (m.link_type === 'board') return boardTitle(m.target_id) || '게시판 미지정';
    if (m.link_type === 'tournament') return tournamentTitle(m.target_id) || '대회 전체';
    if (m.link_type === 'sangju') return '2027 1분기 · 4분기 기록';
    if (m.link_type === 'url') return m.target_id || '링크 미지정';
    if (m.link_type === 'page') return m.target_id || '페이지';
    return LINK_LABELS[m.link_type] || m.link_type;
  }
  function isAccessible(m) {
    if (!m) return false;
    if (C.perms.can('site_edit')) return true;
    var mode = m.access_mode || 'public';
    if (mode === 'public') return true;
    if (mode === 'member') return C.auth.isLoggedIn();
    if (mode === 'roles') {
      var roles = m.allowed_roles || [];
      if (!roles.length) return C.auth.isLoggedIn();
      var me = C.state.roleKey;
      if (roles.indexOf(me) > -1) return true;
      // 상위 등급(rank_order가 더 높은 등급)도 허용
      var mine = C.perms.role(me);
      var myRank = mine ? mine.rank_order : 99;
      return roles.some(function (k) {
        var r = C.perms.role(k);
        return r && r.rank_order >= myRank;
      });
    }
    return true;
  }
  function navItems(scope) {
    return all().filter(function (m) {
      if (!m.is_visible) return false;
      if (!isAccessible(m)) return false;
      if (!scope || scope === 'all') return true;
      var d = m.device_scope || 'all';
      return d === 'all' || d === scope;
    });
  }
  function visibleItems(scope) {
    return navItems(scope || 'all');
  }

  /* ---------------- 관리자 화면 ---------------- */
  function badgeFor(m) {
    var out = [];
    if (m.device_scope && m.device_scope !== 'all') out.push('<span class="tag blue">' + (DEVICE_LABELS[m.device_scope] || m.device_scope) + '</span>');
    if (!m.is_visible) out.push('<span class="tag red">숨김</span>');
    if (m.access_mode && m.access_mode !== 'public') out.push('<span class="tag amber">' + ACCESS_LABELS[m.access_mode] + '</span>');
    return out.join('');
  }

  function rowHtml(m, depth) {
    var kids = childrenOf(m.id);
    return '<div class="menu-row' + (depth ? ' child' : '') + '" draggable="true" data-id="' + C.util.esc(m.id) + '" data-parent="' + C.util.esc(m.parent_id || '') + '">' +
      '<span class="drag" title="드래그해서 순서 변경">⠿</span>' +
      '<span class="mico">' + C.util.esc(m.icon || '📌') + '</span>' +
      '<div class="mgrow"><div class="mt">' + C.util.esc(m.title) + badgeFor(m) + '</div>' +
      '<div class="ms"><span>' + (LINK_LABELS[m.link_type] || m.link_type) + '</span><span>·</span><span>' + C.util.esc(targetLabel(m)) + '</span></div></div>' +
      '<div class="acts">' +
      '<button type="button" class="icon-btn move-btn" data-move="up" aria-label="위로">위로</button>' +
      '<button type="button" class="icon-btn move-btn" data-move="down" aria-label="아래로">아래로</button>' +
      '<button type="button" class="icon-btn" data-edit aria-label="수정">✎</button>' +
      '<button type="button" class="icon-btn danger" data-del aria-label="삭제">🗑</button>' +
      '</div></div>' +
      (kids.length ? kids.map(function (k) { return rowHtml(k, depth + 1); }).join('') : '');
  }

  async function renderAdmin(root) {
    var list = all();
    var tops = childrenOf(null);
    root.innerHTML =
      '<div class="admin-head"><h2>동적 메뉴 관리</h2>' +
      '<button type="button" class="btn primary small" id="menuAdd">+ 메뉴 추가</button>' +
      '<p class="desc">저장하면 홈페이지 헤더·하단 메뉴에 바로 반영됩니다. ⠿ 드래그 또는 위로/아래로 버튼으로 순서를 바꾸고, 상위 메뉴를 고르면 하위 메뉴가 됩니다.</p></div>' +
      '<div class="note">모바일/PC 메뉴를 따로 관리할 수 있어요. 숨김 처리한 메뉴는 관리자에게만 보입니다.</div>' +
      '<div class="card" style="padding:4px 14px" id="menuList">' +
      (tops.length ? tops.map(function (m) { return rowHtml(m, 0); }).join('') :
        '<div class="empty" style="background:transparent"><div class="e-ico">🧭</div><div class="e-t">등록된 메뉴가 없습니다</div><div class="e-s">메뉴 추가를 눌러 첫 메뉴를 만들어 보세요.</div></div>') +
      '</div>' +
      '<div class="section-head"><h2>미리보기</h2><span class="side muted">모바일 하단 메뉴</span></div>' +
      '<div class="card"><div style="display:flex;gap:10px;flex-wrap:wrap">' +
      navItems('mobile').filter(function (m) { return !m.parent_id; }).map(function (m) {
        return '<span class="role-chip">' + C.util.esc(m.icon) + ' ' + C.util.esc(m.title) + '</span>';
      }).join('') + '</div></div>';

    C.util.qs('#menuAdd', root).addEventListener('click', function () { openMenuSheet(null, null); });
    bindRows(root);
  }

  function bindRows(root) {
    C.util.qsa('.menu-row', root).forEach(function (row) {
      var id = row.getAttribute('data-id');
      var m = byId(id);
      if (!m) return;
      C.util.qs('[data-edit]', row).addEventListener('click', function () { openMenuSheet(m); });
      C.util.qs('[data-del]', row).addEventListener('click', function () { removeMenu(m); });
      C.util.qs('[data-move="up"]', row).addEventListener('click', function () { moveMenu(m, -1); });
      C.util.qs('[data-move="down"]', row).addEventListener('click', function () { moveMenu(m, 1); });

      row.addEventListener('dragstart', function (e) {
        row.classList.add('dragging');
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', function () { row.classList.remove('dragging'); clearDrop(); });
      row.addEventListener('dragover', function (e) {
        if (row.classList.contains('dragging')) return;
        e.preventDefault();
        clearDrop();
        row.classList.add('drop-target');
      });
      row.addEventListener('dragleave', function () { row.classList.remove('drop-target'); });
      row.addEventListener('drop', function (e) {
        e.preventDefault();
        var fromId = e.dataTransfer.getData('text/plain');
        row.classList.remove('drop-target');
        reorderByDrag(fromId, id);
      });
    });
  }
  function clearDrop() { C.util.qsa('.menu-row.drop-target').forEach(function (r) { r.classList.remove('drop-target'); }); }

  async function reorderByDrag(fromId, toId) {
    var from = byId(fromId), to = byId(toId);
    if (!from || !to || from.id === to.id) return;
    if ((from.parent_id || null) !== (to.parent_id || null)) {
      C.toast('같은 단계의 메뉴끼리만 순서를 바꿀 수 있어요');
      return;
    }
    var sibs = childrenOf(from.parent_id);
    var fi = sibs.findIndex(function (m) { return m.id === from.id; });
    var ti = sibs.findIndex(function (m) { return m.id === to.id; });
    if (fi < 0 || ti < 0) return;
    sibs.splice(ti, 0, sibs.splice(fi, 1)[0]);
    await persistOrder(sibs);
  }

  async function moveMenu(m, dir) {
    var sibs = childrenOf(m.parent_id);
    var i = sibs.findIndex(function (x) { return x.id === m.id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= sibs.length) return;
    var tmp = sibs[i]; sibs[i] = sibs[j]; sibs[j] = tmp;
    await persistOrder(sibs);
  }

  async function persistOrder(sibs) {
    try {
      for (var i = 0; i < sibs.length; i++) {
        if (sibs[i].sort_order === i + 1) continue;
        await C.db.update('cms_menus', sibs[i].id, { sort_order: i + 1 });
      }
      await C.audit('menu_change', 'cms_menus', sibs[0] ? sibs[0].id : '', { note: '메뉴 순서 변경' });
      await C.layout.load();
      C.app.refresh();
      C.toast('메뉴 순서를 저장했어요');
    } catch (e) {
      C.toast('순서 저장 실패: ' + (e.message || '권한을 확인해 주세요'));
    }
  }

  async function removeMenu(m) {
    var kids = childrenOf(m.id);
    var ok = await C.confirm({
      title: '메뉴 삭제',
      message: '「' + m.title + '」 메뉴를 삭제할까요?' + (kids.length ? ' 하위 메뉴 ' + kids.length + '개도 함께 삭제됩니다.' : ' 게시판·게시글은 삭제되지 않습니다.'),
      confirmText: '삭제', danger: true
    });
    if (!ok) return;
    try {
      var ids = [];
      (function collect(id) {
        ids.push(id);
        childrenOf(id).forEach(function (k) { collect(k.id); });
      })(m.id);
      for (var i = 0; i < ids.length; i++) await C.db.remove('cms_menus', ids[i]);
      await C.audit('menu_change', 'cms_menus', m.id, { action: 'delete', title: m.title });
      await C.layout.load();
      C.closeSheet();
      C.app.refresh();
      C.toast('메뉴를 삭제했어요');
    } catch (e) {
      C.toast('삭제 실패: ' + (e.message || '권한을 확인해 주세요'));
    }
  }

  /* ---------------- 메뉴 편집 시트 ---------------- */
  function optionList(items, selected, placeholder) {
    return '<option value="">' + C.util.esc(placeholder || '선택') + '</option>' + items.map(function (it) {
      return '<option value="' + C.util.esc(it.value) + '"' + (String(it.value) === String(selected) ? ' selected' : '') + '>' + C.util.esc(it.label) + '</option>';
    }).join('');
  }

  function openMenuSheet(menu, parentId) {
    var editing = !!menu;
    var m = menu ? C.util.clone(menu) : {
      id: null, parent_id: parentId || null, title: '', icon: '📌', sort_order: 0,
      device_scope: 'all', link_type: 'board', target_id: '', access_mode: 'public',
      allowed_roles: [], is_visible: true
    };
    var excludeIds = [];
    if (editing) {
      (function collect(id) { excludeIds.push(String(id)); childrenOf(id).forEach(function (k) { collect(k.id); }); })(m.id);
    }
    var parentOptions = all().filter(function (x) { return excludeIds.indexOf(String(x.id)) === -1; }).map(function (x) {
      return { value: x.id, label: (x.parent_id ? '↳ ' : '') + x.title };
    });
    var body =
      '<div class="field"><label for="mnTitle">메뉴 이름</label><input class="input" id="mnTitle" maxlength="30" placeholder="예: 대회 안내" value="' + C.util.esc(m.title) + '"></div>' +
      '<div class="field"><span class="label">아이콘</span><div class="icon-grid" id="mnIcons">' +
      ICONS.map(function (ic) { return '<button type="button" data-icon="' + ic + '" class="' + (ic === m.icon ? 'on' : '') + '">' + ic + '</button>'; }).join('') +
      '</div><p class="hint">선택한 아이콘이 하단 메뉴·목록에 표시됩니다.</p></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="mnLinkType">연결 대상</label><select class="input" id="mnLinkType">' +
      Object.keys(LINK_LABELS).map(function (k) { return '<option value="' + k + '"' + (k === m.link_type ? ' selected' : '') + '>' + LINK_LABELS[k] + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label for="mnParent">상위 메뉴</label><select class="input" id="mnParent">' +
      optionList(parentOptions, m.parent_id, '없음 (최상위 메뉴)') + '</select></div>' +
      '<div class="field full" id="mnTargetField"></div>' +
      '</div>' +
      '<div class="field"><span class="label">노출 기기</span><div class="seg" id="mnDevice">' +
      ['all', 'mobile', 'pc'].map(function (d) { return '<button type="button" data-dev="' + d + '" class="' + (m.device_scope === d ? 'on' : '') + '">' + DEVICE_LABELS[d] + '</button>'; }).join('') +
      '</div><p class="hint">모바일과 PC에 서로 다른 메뉴를 둘 수 있습니다.</p></div>' +
      '<div class="field"><span class="label">공개 범위</span><div class="seg" id="mnAccess">' +
      ['public', 'member', 'roles'].map(function (a) { return '<button type="button" data-access="' + a + '" class="' + (m.access_mode === a ? 'on' : '') + '">' + ACCESS_LABELS[a] + '</button>'; }).join('') +
      '</div>' +
      '<div id="mnRoles" class="hidden" style="margin-top:10px"><div class="chips" style="margin:0">' +
      (C.state.roles || []).map(function (r) {
        return '<button type="button" class="soft' + ((m.allowed_roles || []).indexOf(r.key) > -1 ? ' on' : '') + '" data-role="' + r.key + '">' + C.util.esc(r.name) + '</button>';
      }).join('') + '</div><p class="hint">선택한 등급 이상만 이 메뉴를 볼 수 있습니다.</p></div></div>' +
      '<div class="check-row"><div><div class="ct">메뉴 공개</div><div class="cs">끄면 관리자에게만 보입니다</div></div>' +
      '<button type="button" class="switch ' + (m.is_visible ? 'on' : '') + '" id="mnVisible" role="switch" aria-checked="' + (m.is_visible ? 'true' : 'false') + '"></button></div>';

    var footer = (editing ? '<button type="button" class="btn danger" id="mnDelete">삭제</button>' : '') +
      '<button type="button" class="btn primary" id="mnSave">' + (editing ? '저장' : '메뉴 만들기') + '</button>';

    var root = C.sheet({ title: editing ? '메뉴 수정' : '새 메뉴', subtitle: '저장하면 홈페이지에 바로 반영됩니다', body: body, footer: footer, onMount: mount });
    if (!root) return;

    function mount(bodyEl) {
      var linkSel = C.util.qs('#mnLinkType', bodyEl);
      var targetField = C.util.qs('#mnTargetField', bodyEl);

      function drawTarget() {
        var lt = linkSel.value;
        if (lt === 'board') {
          if (!m.target_id) m.target_id = ((C.state.boards || [])[0] || {}).id || '';
          targetField.innerHTML = '<label for="mnTarget">게시판 선택</label><select class="input" id="mnTarget">' +
            optionList((C.state.boards || []).map(function (b) { return { value: b.id, label: b.title + (b.board_type === 'notice' ? ' (공지)' : '') }; }), m.target_id, '게시판을 선택하세요') + '</select>' +
            ((C.state.boards || []).length ? '' : '<p class="hint">먼저 게시판을 만들어 주세요.</p>');
        } else if (lt === 'tournament') {
          targetField.innerHTML = '<label for="mnTarget">대회 선택</label><select class="input" id="mnTarget">' +
            optionList((C.state.tournaments || []).map(function (t) { return { value: t.id, label: t.title }; }), m.target_id, '대회 전체 목록') + '</select>';
        } else if (lt === 'sangju') {
          targetField.innerHTML = '<p class="hint">상주대회 화면(2027 1분기 준비중 · 2026 4분기 기록)으로 연결됩니다.</p>';
        } else if (lt === 'url') {
          targetField.innerHTML = '<label for="mnTarget">링크 주소</label><input class="input" id="mnTarget" placeholder="https://..." value="' + C.util.esc(m.target_id || '') + '"><p class="hint">외부 페이지나 기존 대회 앱 주소를 넣을 수 있어요.</p>';
        } else if (lt === 'page') {
          targetField.innerHTML = '<label for="mnTarget">페이지 이름</label><input class="input" id="mnTarget" placeholder="예: 회칙" value="' + C.util.esc(m.target_id || '') + '">';
        } else {
          targetField.innerHTML = '';
        }
      }
      drawTarget();
      linkSel.addEventListener('change', function () { m.target_id = ''; drawTarget(); });

      C.util.qsa('#mnIcons button', bodyEl).forEach(function (b) {
        b.addEventListener('click', function () {
          C.util.qsa('#mnIcons button', bodyEl).forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          m.icon = b.getAttribute('data-icon');
        });
      });
      C.util.qsa('#mnDevice button', bodyEl).forEach(function (b) {
        b.addEventListener('click', function () {
          C.util.qsa('#mnDevice button', bodyEl).forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on'); m.device_scope = b.getAttribute('data-dev');
        });
      });
      C.util.qsa('#mnAccess button', bodyEl).forEach(function (b) {
        b.addEventListener('click', function () {
          C.util.qsa('#mnAccess button', bodyEl).forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on'); m.access_mode = b.getAttribute('data-access');
          C.util.qs('#mnRoles', bodyEl).classList.toggle('hidden', m.access_mode !== 'roles');
        });
      });
      C.util.qs('#mnRoles', bodyEl).classList.toggle('hidden', m.access_mode !== 'roles');
      C.util.qsa('#mnRoles [data-role]', bodyEl).forEach(function (b) {
        b.addEventListener('click', function () { b.classList.toggle('on'); });
      });
      C.util.qs('#mnVisible', bodyEl).addEventListener('click', function () {
        m.is_visible = !m.is_visible;
        this.classList.toggle('on', m.is_visible);
        this.setAttribute('aria-checked', m.is_visible ? 'true' : 'false');
      });

      C.util.qs('#mnSave', root).addEventListener('click', async function () {
        var title = C.util.qs('#mnTitle', bodyEl).value.trim();
        if (!title) { C.toast('메뉴 이름을 입력해 주세요'); return; }
        var payload = {
          title: title,
          icon: m.icon || '📌',
          parent_id: C.util.qs('#mnParent', bodyEl).value || null,
          device_scope: m.device_scope,
          link_type: linkSel.value,
          target_id: (C.util.qs('#mnTarget', bodyEl) ? C.util.qs('#mnTarget', bodyEl).value.trim() : '') || null,
          access_mode: m.access_mode,
          allowed_roles: C.util.qsa('#mnRoles [data-role].on', bodyEl).map(function (b) { return b.getAttribute('data-role'); }),
          is_visible: m.is_visible
        };
        if (payload.link_type === 'board' && !payload.target_id) {
          C.toast('연결할 게시판을 선택해 주세요'); return;
        }
        if (payload.link_type === 'url' && !/^https:\/\//.test(payload.target_id || '')) {
          C.toast('외부 링크는 https:// 로 시작해야 합니다'); return;
        }
        var saveBtn = this; saveBtn.disabled = true;
        try {
          if (editing) {
            await C.db.update('cms_menus', m.id, payload);
          } else {
            var sibs = childrenOf(payload.parent_id);
            payload.sort_order = sibs.length ? Math.max.apply(null, sibs.map(function (s) { return s.sort_order || 0; })) + 1 : (all().length + 1);
            await C.db.insert('cms_menus', payload);
          }
          await C.audit('menu_change', 'cms_menus', editing ? m.id : title, { action: editing ? 'update' : 'create', detail: payload });
          await C.layout.load();
          C.closeSheet();
          C.app.refresh();
          C.toast(editing ? '메뉴를 수정했어요' : '메뉴를 만들었어요');
        } catch (e) {
          saveBtn.disabled = false;
          C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요'));
        }
      });

      if (editing) {
        C.util.qs('#mnDelete', root).addEventListener('click', function () { removeMenu(m); });
      }
    }
  }

  C.menus = {
    all: all,
    childrenOf: childrenOf,
    byId: byId,
    resolveLink: resolveLink,
    isAccessible: isAccessible,
    navItems: navItems,
    visibleItems: visibleItems,
    openSheet: openMenuSheet,
    labels: { link: LINK_LABELS, device: DEVICE_LABELS, access: ACCESS_LABELS }
  };
  C.views = C.views || {};
  C.views.adminMenus = renderAdmin;
})();
