/* =========================================================================
 * 회원 · 등급 · 11종 세부 권한 (js/cms-perms.js)
 * - 기본 6등급 + 커스텀 등급 생성/이름 변경/삭제
 * - 등급별 기본 권한 표(11종 체크박스) → cms_roles.permissions
 * - 회원별 등급 지정 + 개별 허용/차단 → cms_user_permissions
 * - 화면은 UI 게이트일 뿐, 실제 차단은 DB의 cms_has_perm()/RLS가 담당
 * ========================================================================= */
(function () {
  'use strict';
  var C = window.CMS;
  var KEYS = C.CONFIG.PERM_KEYS;
  var LABELS = C.CONFIG.PERM_LABELS;
  var PERM_HINT = {
    menu_access: '메뉴를 보고 이동', board_read: '게시글 읽기', post_write: '글·댓글 작성',
    post_edit: '남의 글 수정', post_delete: '글·댓글 삭제', member_manage: '회원·등급 관리',
    tournament_manage: '대회 생성·설정', roster_manage: '참가 명단 관리', score_input: '점수 입력',
    notice_manage: '공지 작성·관리', site_edit: '메뉴·게시판·홈 편집'
  };

  function roles() { return (C.state.roles || []).slice().sort(function (a, b) { return (a.rank_order || 99) - (b.rank_order || 99); }); }
  function roleByKey(k) { return roles().filter(function (r) { return r.key === k; })[0] || null; }
  function permOf(role, key) {
    if (!role || !role.permissions) return false;
    return !!role.permissions[key];
  }

  async function loadMembers() {
    var list = [];
    try { list = await C.db.select('profiles', { columns: 'id,display_name,club_name,role,perms,created_at' }); }
    catch (e) { list = []; }
    list.forEach(function (m) { m.name = m.display_name || m.name || ''; });
    list.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); });
    return list;
  }
  async function loadUserPerms() {
    try { return await C.db.select('cms_user_permissions', {}); }
    catch (e) { return []; }
  }

  /* ---------------- 화면 ---------------- */
  async function renderAdmin(root) {
    root.innerHTML =
      '<div class="admin-head"><h2>회원 · 등급 · 세부 권한</h2>' +
      '<button class="btn primary small" id="roleAdd">+ 등급 추가</button>' +
      '<p class="desc">등급별 기본 권한을 정하고, 회원마다 필요한 권한만 따로 허용/차단할 수 있어요. 저장값은 DB(cms_roles·cms_user_permissions)에 기록되고 서버 RLS가 함께 검증합니다.</p></div>' +
      '<div class="note">권한은 화면에서 버튼을 숨기는 방식이 아니라 DB 함수 <b>cms_has_perm()</b>로 한 번 더 막습니다. SQL(01_cms_schema.sql)이 적용되면 서버에서도 동일하게 차단됩니다.</div>' +
      '<div class="section-head" style="margin-top:6px"><h2>등급별 기본 권한</h2><span class="side muted">11종 · 옆으로 밀기</span></div>' +
      '<div class="table-wrap mat-scroll" id="roleMatrix"></div>' +
      '<p class="hint" style="margin:6px 2px 0">표를 옆으로 밀면 모든 등급의 권한을 볼 수 있어요. 최고 관리자는 항상 전체 권한입니다.</p>' +
      '<div class="section-head"><h2>회원별 등급·개별 권한</h2><span class="side muted" id="memberCount"></span></div>' +
      '<div class="toolbar"><input class="input" id="memSearch" placeholder="이름 검색" style="max-width:240px"></div>' +
      '<div class="card tight" id="memberList" style="padding:4px 16px"></div>';

    drawMatrix();
    var members = await loadMembers();
    var perms = await loadUserPerms();
    drawMembers(members, perms);

    C.util.qs('#roleAdd', root).addEventListener('click', function () { openRoleSheet(null); });
    var timer = null;
    C.util.qs('#memSearch', root).addEventListener('input', function (e) {
      clearTimeout(timer);
      var q = e.target.value.trim().toLowerCase();
      timer = setTimeout(function () { drawMembers(members.filter(function (m) { return (m.name || '').toLowerCase().indexOf(q) > -1; }), perms); }, 180);
    });

    function drawMatrix() {
      var box = C.util.qs('#roleMatrix', root);
      var rs = roles();
      box.innerHTML = '<table class="grid mat-table"><thead><tr><th style="min-width:150px">세부 권한</th>' +
        rs.map(function (r) {
          return '<th class="center" style="min-width:92px"><div style="font-size:12.5px;color:var(--ink)">' + C.util.esc(r.name) + '</div>' +
            '<div style="font-size:10.5px;color:var(--faint);font-weight:600">' + (r.is_system ? '기본 등급' : '커스텀') + '</div></th>';
        }).join('') + '</tr></thead><tbody>' +
        KEYS.map(function (k) {
          return '<tr><td><div style="font-weight:800;font-size:12.5px">' + LABELS[k] + '</div>' +
            '<div style="font-size:10.5px;color:var(--faint);font-weight:600">' + (PERM_HINT[k] || '') + '</div></td>' +
            rs.map(function (r) {
              return '<td class="center"><input type="checkbox" class="cb" data-role-perm="' + r.key + '" data-key="' + k + '"' +
                (permOf(r, k) ? ' checked' : '') + (r.key === 'super_admin' ? ' disabled' : '') + '></td>';
            }).join('') + '</tr>';
        }).join('') + '</tbody></table>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;padding:12px 12px 14px">' +
        rs.map(function (r) {
          return '<span class="role-chip">' + C.util.esc(r.name) +
            (!r.is_system ? ' <button type="button" class="text-btn danger" data-del-role="' + C.util.esc(r.key) + '" style="font-size:11px">삭제</button>' : '') +
            '</span>';
        }).join('') + '</div>';

      C.util.qsa('[data-role-perm]', box).forEach(function (cb) {
        cb.addEventListener('change', async function () {
          var roleKey = cb.getAttribute('data-role-perm');
          var role = roleByKey(roleKey);
          if (!role) return;
          var next = {};
          C.util.qsa('[data-role-perm="' + roleKey + '"]', box).forEach(function (x) { next[x.getAttribute('data-key')] = !!x.checked; });
          try {
            await C.db.update('cms_roles', roleKey, { permissions: next }, 'key');
            role.permissions = next;
            await C.audit('perm_change', 'cms_roles', roleKey, { permissions: next });
            C.toast(role.name + ' 권한을 저장했어요');
            // 내 권한이면 즉시 반영
            await C.perms.reload();
            C.app.refreshLayout();
          } catch (e) {
            cb.checked = !cb.checked;
            C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요'));
          }
        });
      });
      C.util.qsa('[data-del-role]', box).forEach(function (b) {
        b.addEventListener('click', function () { deleteRole(b.getAttribute('data-del-role')); });
      });
    }

    function drawMembers(list, permRows) {
      var box = C.util.qs('#memberList', root);
      C.util.qs('#memberCount', root).textContent = list.length + '명';
      if (!list.length) {
        box.innerHTML = '<div class="empty" style="background:transparent;padding:24px 0"><div class="e-ico">👥</div><div class="e-t">회원 목록을 불러올 수 없습니다</div>' +
          '<div class="e-s">Supabase profiles 읽기 권한이 필요할 수 있어요. 기존 회원 계정은 그대로 유지됩니다.</div></div>';
        return;
      }
      box.innerHTML = list.map(function (m) {
        var row = permRows.filter(function (p) { return String(p.user_id) === String(m.id); })[0];
        var roleKey = row ? row.cms_role : (C.perms.legacyRoleKey(m.role));
        var oc = row && row.overrides ? Object.keys(row.overrides).length : 0;
        return '<div class="menu-row" style="align-items:center">' +
          '<span class="avatar" style="width:38px;height:38px;font-size:15px;background:var(--blue-soft);color:var(--blue)">' + C.util.esc((m.name || '?').slice(0, 1)) + '</span>' +
          '<div class="mgrow"><div class="mt">' + C.util.esc(m.name || '이름 없음') + '</div>' +
          '<div class="ms"><span>' + C.util.esc(roleNameOf(roleKey)) + '</span>' + (oc ? '<span>· 개별 권한 ' + oc + '개</span>' : '') + '</div></div>' +
          '<div class="acts" style="align-items:center;gap:6px">' +
          '<select class="input" data-role-select="' + C.util.esc(m.id) + '" style="min-height:36px;padding:6px 26px 6px 9px;font-size:12.5px;width:118px">' +
          roles().map(function (r) { return '<option value="' + r.key + '"' + (r.key === roleKey ? ' selected' : '') + '>' + C.util.esc(r.name) + '</option>'; }).join('') +
          '</select>' +
          '<button class="icon-btn" data-edit-perm="' + C.util.esc(m.id) + '" title="개별 권한">🔑</button>' +
          '</div></div>';
      }).join('');

      C.util.qsa('[data-role-select]', box).forEach(function (sel) {
        sel.addEventListener('change', async function () {
          var userId = sel.getAttribute('data-role-select');
          var member = list.filter(function (m) { return String(m.id) === String(userId); })[0];
          var row = permRows.filter(function (p) { return String(p.user_id) === String(userId); })[0];
          var prevRole = row ? row.cms_role : (C.perms.legacyRoleKey(member && member.role));
          var isSelf = C.state.user && String(C.state.user.id) === String(userId);
          var ok = await C.confirm({
            title: '등급 변경',
            message: (member ? member.name : '회원') + ' 님 등급을 ' + roleNameOf(prevRole) + ' → ' + roleNameOf(sel.value) + '(으)로 바꿀까요?' +
              (isSelf ? ' 본인 등급을 낮추면 관리자 화면에 못 들어갈 수 있습니다.' : ''),
            confirmText: '변경', danger: isSelf
          });
          if (!ok) { sel.value = prevRole; return; }
          try {
            await C.db.upsert('cms_user_permissions', {
              user_id: userId,
              cms_role: sel.value,
              overrides: (row && row.overrides) || {},
              updated_at: new Date().toISOString()
            }, 'user_id');
            if (row) row.cms_role = sel.value;
            else permRows.push({ user_id: userId, cms_role: sel.value, overrides: {} });
            await C.audit('perm_change', 'cms_user_permissions', userId, { cms_role: sel.value, member: member && member.name });
            C.toast('등급을 ' + roleNameOf(sel.value) + '(으)로 바꿨어요');
            if (C.state.user && String(C.state.user.id) === String(userId)) { await C.perms.reload(); }
          } catch (e) {
            sel.value = prevRole;
            C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요'));
          }
        });
      });
      C.util.qsa('[data-edit-perm]', box).forEach(function (b) {
        b.addEventListener('click', function () {
          var userId = b.getAttribute('data-edit-perm');
          var member = list.filter(function (m) { return String(m.id) === String(userId); })[0];
          var row = permRows.filter(function (p) { return String(p.user_id) === String(userId); })[0];
          openPermSheet(member, row, function (saved) {
            var idx = permRows.findIndex(function (p) { return String(p.user_id) === String(userId); });
            if (idx > -1) permRows[idx] = saved; else permRows.push(saved);
            drawMembers(list, permRows);
          });
        });
      });
    }
  }

  function roleNameOf(key) {
    var r = roleByKey(key);
    return r ? r.name : C.perms.roleName(key);
  }

  /* ---------------- 개별 권한 시트 ---------------- */
  function openPermSheet(member, row, onSaved) {
    if (!member) { C.toast('회원을 찾을 수 없습니다'); return; }
    var roleKey = row ? row.cms_role : (C.perms.legacyRoleKey(member.role));
    var role = roleByKey(roleKey);
    var overrides = C.util.clone((row && row.overrides) || {});
    var body = '<div class="note gray" style="margin-bottom:14px">' +
      C.util.esc(member.name || '회원') + ' · 기본 등급 <b>' + C.util.esc(roleNameOf(roleKey)) + '</b><br>기본값을 그대로 쓰려면 「기본」을 고르세요.</div>' +
      KEYS.map(function (k) {
        var base = role && role.permissions ? !!role.permissions[k] : false;
        var cur = Object.prototype.hasOwnProperty.call(overrides, k) ? (overrides[k] ? 'true' : 'false') : 'default';
        return '<div class="check-row" data-perm-row="' + k + '">' +
          '<div><div class="ct">' + LABELS[k] + '</div><div class="cs">등급 기본: ' + (base ? '허용' : '차단') + '</div></div>' +
          '<div class="seg" style="width:150px;flex:none">' +
          '<button type="button" data-v="default" class="' + (cur === 'default' ? 'on' : '') + '">기본</button>' +
          '<button type="button" data-v="true" class="' + (cur === 'true' ? 'on' : '') + '">허용</button>' +
          '<button type="button" data-v="false" class="' + (cur === 'false' ? 'on' : '') + '">차단</button>' +
          '</div></div>';
      }).join('');

    var root = C.sheet({
      title: '개별 권한 설정',
      subtitle: (member.name || '회원') + ' 님에게만 적용되는 예외 권한',
      body: body,
      footer: '<button type="button" class="btn primary" id="permSave">저장</button>',
      onMount: function (bodyEl) {
        C.util.qsa('[data-perm-row]', bodyEl).forEach(function (r) {
          var k = r.getAttribute('data-perm-row');
          C.util.qsa('.seg button', r).forEach(function (b) {
            b.addEventListener('click', function () {
              C.util.qsa('.seg button', r).forEach(function (x) { x.classList.remove('on'); });
              b.classList.add('on');
              var v = b.getAttribute('data-v');
              if (v === 'default') delete overrides[k];
              else overrides[k] = (v === 'true');
            });
          });
        });
        C.util.qs('#permSave', root).addEventListener('click', async function () {
          var btn = this; btn.disabled = true;
          try {
            var saved = await C.db.upsert('cms_user_permissions', {
              user_id: member.id,
              cms_role: roleKey,
              overrides: overrides,
              updated_at: new Date().toISOString()
            }, 'user_id');
            await C.audit('perm_change', 'cms_user_permissions', member.id, { overrides: overrides, member: member.name });
            C.closeSheet();
            C.toast('개별 권한을 저장했어요');
            if (onSaved) onSaved(saved || { user_id: member.id, cms_role: roleKey, overrides: overrides });
          } catch (e) {
            C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요'));
            btn.disabled = false;
          }
        });
      }
    });
  }

  /* ---------------- 등급 추가 ---------------- */
  function openRoleSheet() {
    var body = '<div class="field"><label for="rlName">등급 이름</label><input class="input" id="rlName" maxlength="20" placeholder="예: 명예 회장"></div>' +
      '<div class="field"><label for="rlRank">서열</label><input class="input" id="rlRank" type="number" min="1" max="99" value="' + (roles().length + 1) + '">' +
      '<p class="hint">숫자가 작을수록 상위 등급입니다. 상위 등급은 하위 등급의 메뉴·게시판을 함께 볼 수 있어요.</p></div>' +
      '<div class="note gray">만든 뒤 표에서 11종 권한을 체크해 주세요.</div>';
    var root = C.sheet({
      title: '등급 추가',
      body: body,
      footer: '<button type="button" class="btn primary" id="rlSave">만들기</button>',
      onMount: function (bodyEl) {
        C.util.qs('#rlSave', root).addEventListener('click', async function () {
          var name = C.util.qs('#rlName', bodyEl).value.trim();
          if (!name) { C.toast('등급 이름을 입력해 주세요'); return; }
          var rlBtn = this; rlBtn.disabled = true;
          var key = 'custom_' + Date.now().toString(36);
          var emptyPerms = {};
          KEYS.forEach(function (k) { emptyPerms[k] = false; });
          try {
            await C.db.insert('cms_roles', {
              key: key, name: name,
              rank_order: Number(C.util.qs('#rlRank', bodyEl).value) || (roles().length + 1),
              is_system: false, permissions: emptyPerms
            });
            await C.audit('perm_change', 'cms_roles', key, { action: 'create_role', name: name });
            await C.layout.load();
            C.closeSheet();
            C.app.refresh();
            C.toast('등급을 만들었어요. 표에서 권한을 체크해 주세요');
          } catch (e) { rlBtn.disabled = false; C.toast('실패: ' + (e.message || '권한을 확인해 주세요')); }
        });
      }
    });
  }

  async function deleteRole(key) {
    var role = roleByKey(key);
    if (!role) return;
    if (role.is_system) { C.toast('기본 등급은 삭제할 수 없어요'); return; }
    var ok = await C.confirm({ title: '등급 삭제', message: '「' + role.name + '」 등급을 삭제할까요? 이 등급을 쓰는 회원은 일반 회원으로 바뀌어야 합니다.', confirmText: '삭제', danger: true });
    if (!ok) return;
    try {
      await C.db.remove('cms_roles', key, 'key');
      await C.audit('perm_change', 'cms_roles', key, { action: 'delete_role' });
      await C.layout.load();
      C.app.refresh();
      C.toast('등급을 삭제했어요');
    } catch (e) { C.toast('삭제 실패: 사용 중인 회원이 있는지 확인해 주세요 (' + e.message + ')'); }
  }

  C.members = { load: loadMembers, loadPerms: loadUserPerms };
  C.views = C.views || {};
  C.views.adminRoles = renderAdmin;
})();
