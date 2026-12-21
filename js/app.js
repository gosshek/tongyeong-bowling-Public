/* =========================================================================
 * 라우터 · 앱 셸 · 관리자 대시보드 (js/app.js)
 * - 해시 라우팅(#/home, #/board/:id, #/post/:id, #/admin/...)
 * - 헤더·동적 내비게이션·관리자 탭 렌더링
 * - 로그인/계정 시트, 권한 게이트
 * ========================================================================= */
(function () {
  'use strict';
  var C = window.CMS;
  var app = { route: null, renderToken: 0 };

  /* ---------------- 라우트 정의 ---------------- */
  var ROUTES = [
    { re: /^\/?$/, view: 'home', nav: 'home' },
    { re: /^\/home$/, view: 'home', nav: 'home' },
    { re: /^\/menus$/, view: 'more', nav: 'more' },
    { re: /^\/board\/([^\/\?]+)$/, view: 'board', nav: 'board' },
    { re: /^\/post\/([^\/\?]+)$/, view: 'post' },
    { re: /^\/tournament$/, view: 'tournament', nav: 'tournament' },
    { re: /^\/sangju$/, view: 'sangju', nav: 'sangju' },
    { re: /^\/page\/(.+)$/, view: 'page' },
    { re: /^\/admin$/, view: 'adminHome', admin: true },
    { re: /^\/admin\/menus$/, view: 'adminMenus', admin: true, perm: 'site_edit' },
    { re: /^\/admin\/boards$/, view: 'adminBoards', admin: true, perm: 'site_edit' },
    { re: /^\/admin\/posts$/, view: 'adminPosts', admin: true, perm: 'site_edit' },
    { re: /^\/admin\/roles$/, view: 'adminRoles', admin: true, perm: 'member_manage' },
    { re: /^\/admin\/clubs$/, view: 'adminClubs', admin: true, perm: 'member_manage' },
    { re: /^\/admin\/site$/, view: 'adminSite', admin: true, perm: 'site_edit' },
    { re: /^\/admin\/tournaments$/, view: 'adminTournaments', admin: true, perm: 'tournament_manage' },
    { re: /^\/admin\/audit$/, view: 'adminAudit', admin: true, perm: 'member_manage' }
  ];

  function parseHash() {
    var h = location.hash || '#/home';
    if (h.charAt(0) === '#') h = h.slice(1);
    var qIndex = h.indexOf('?');
    var path = qIndex > -1 ? h.slice(0, qIndex) : h;
    var query = {};
    if (qIndex > -1) {
      h.slice(qIndex + 1).split('&').forEach(function (kv) {
        var i = kv.indexOf('=');
        if (i > -1) query[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
      });
    }
    return { path: path || '/home', query: query };
  }
  function matchRoute(path) {
    for (var i = 0; i < ROUTES.length; i++) {
      var m = ROUTES[i].re.exec(path);
      if (m) return { def: ROUTES[i], params: m.slice(1) };
    }
    return null;
  }

  /* ---------------- 헤더 · 내비게이션 ---------------- */
  function renderHeader(subtitle, showBack) {
    var site = C.state.site || {};
    var titleEl = document.getElementById('siteTitle');
    var subEl = document.getElementById('siteSubtitle');
    var logoEl = document.getElementById('brandLogo');
    var authBtn = document.getElementById('authBtn');
    var backBtn = document.getElementById('backBtn');
    titleEl.textContent = site.site_title || '통영볼링';
    if (site.site_title) document.title = site.site_title;
    subEl.textContent = subtitle || site.site_subtitle || '';
    if (site.logo_url) logoEl.innerHTML = '<img src="' + C.util.esc(site.logo_url) + '" alt="">';
    else logoEl.textContent = '🎳';
    backBtn.hidden = !showBack;
    if (C.auth.isLoggedIn()) {
      var nm = (C.state.profile && C.state.profile.name) || (C.state.user && C.state.user.name) || '내 계정';
      authBtn.innerHTML = '<span class="who">' + C.util.esc(nm) + '</span>';
      authBtn.classList.add('ghost');
    } else {
      authBtn.textContent = '로그인';
      authBtn.classList.remove('ghost');
    }
  }

  function navButton(item, active, scope) {
    var label = item.title;
    var icon = item.icon || '📌';
    var isMore = item.id === '__more';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'on' : '';
    btn.setAttribute('data-nav', item.id);
    if (isMore) {
      btn.innerHTML = '<span class="ico">☰</span><span>' + label + '</span>';
    } else {
      btn.innerHTML = '<span class="ico">' + C.util.esc(icon) + '</span><span>' + C.util.esc(label) + '</span>';
    }
    btn.addEventListener('click', function () {
      if (isMore) C.app.go('#/menus');
      else C.app.go(item._link);
    });
    return btn;
  }

  function renderNav(currentDef, path, query) {
    var bottom = document.getElementById('bottomNav');
    var pc = document.getElementById('pcNav');
    bottom.innerHTML = ''; pc.innerHTML = '';

    var mobile = C.menus.navItems('mobile').filter(function (m) { return !m.parent_id; });
    var desktop = C.menus.navItems('pc').filter(function (m) { return !m.parent_id; });

    function isActive(m) {
      var link = C.menus.resolveLink(m);
      if (m.link_type === 'home') return path === '/home' || path === '/';
      if (m.link_type === 'board') return path.indexOf('/board/' + m.target_id) === 0 || path.indexOf('/post/') === 0 && app.route && app.route.def.view === 'post' && app.currentBoardId === m.target_id;
      if (m.link_type === 'tournament') return path === '/tournament';
      if (m.link_type === 'sangju') return path === '/sangju';
      return link === '#' + path;
    }

    mobile.slice(0, 4).forEach(function (m) {
      bottom.appendChild(navButton(Object.assign({ _link: C.menus.resolveLink(m) }, m), isActive(m), 'mobile'));
    });
    bottom.appendChild(navButton({ id: '__more', title: '더보기' }, currentDef && currentDef.view === 'more', 'mobile'));

    desktop.slice(0, 7).forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = m.title;
      if (isActive(m)) b.classList.add('on');
      b.addEventListener('click', function () { C.app.go(C.menus.resolveLink(m)); });
      pc.appendChild(b);
    });
  }

  function menuGate(path, id) {
    var menus = C.state.menus || [];
    var target = null;
    if (path.indexOf('/board/') === 0) {
      target = menus.filter(function (m) { return m.link_type === 'board' && String(m.target_id) === String(id); })[0] || null;
    } else if (path === '/tournament') {
      target = menus.filter(function (m) { return m.link_type === 'tournament'; })[0] || null;
    } else if (path === '/sangju') {
      target = menus.filter(function (m) { return m.link_type === 'sangju'; })[0] || null;
    } else if (path === '/home') {
      target = menus.filter(function (m) { return m.link_type === 'home'; })[0] || null;
    }
    if (!target) return null;
    if (target.is_visible === false && !C.perms.can('site_edit')) return target;
    return C.menus.isAccessible(target) ? null : target;
  }

  function renderAdminTabs(viewName) {
    var bar = document.getElementById('adminTabs');
    if (!app.route || !app.route.def.admin) { bar.hidden = true; bar.innerHTML = ''; return; }
    var tabs = [
      { view: 'adminHome', label: '대시보드', href: '#/admin' },
      { view: 'adminMenus', label: '메뉴', href: '#/admin/menus', perm: 'site_edit' },
      { view: 'adminBoards', label: '게시판', href: '#/admin/boards', perm: 'site_edit' },
      { view: 'adminPosts', label: '글 관리', href: '#/admin/posts', perm: 'site_edit' },
      { view: 'adminRoles', label: '회원·권한', href: '#/admin/roles', perm: 'member_manage' },
      { view: 'adminClubs', label: '클럽', href: '#/admin/clubs', perm: 'member_manage' },
      { view: 'adminSite', label: '홈 편집', href: '#/admin/site', perm: 'site_edit' },
      { view: 'adminTournaments', label: '대회', href: '#/admin/tournaments', perm: 'tournament_manage' },
      { view: 'adminAudit', label: '로그', href: '#/admin/audit', perm: 'member_manage' }
    ].filter(function (t) { return !t.perm || C.perms.can(t.perm); });
    bar.hidden = false;
    bar.innerHTML = '';
    tabs.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = t.label;
      if (t.view === viewName) b.classList.add('on');
      b.addEventListener('click', function () { C.app.go(t.href); });
      bar.appendChild(b);
    });
  }

  /* ---------------- 렌더 ---------------- */
  async function render() {
    var parsed = parseHash();
    var match = matchRoute(parsed.path);
    if (!match) {
      renderHeader('', true); renderNav(null, parsed.path, parsed.query); renderAdminTabs(null);
      document.getElementById('main').innerHTML = '<div class="empty" style="margin-top:20px"><div class="e-ico">🔍</div><div class="e-t">없는 화면입니다</div><div class="e-s">주소가 바뀌었거나 잘못된 링크입니다.</div><button class="btn primary small" style="margin-top:14px" onclick="location.hash=\'#/home\'">홈으로</button></div>';
      window.scrollTo(0, 0); return;
    }
    app.navCount = (app.navCount || 0) + 1;
    app.route = match;
    var def = match.def;
    var token = ++app.renderToken;
    var main = document.getElementById('main');
    var appEl = document.getElementById('app');

    var isAdmin = !!def.admin;
    document.body.setAttribute('data-view', isAdmin ? 'admin' : 'public');
    appEl.classList.toggle('admin', isAdmin);
    appEl.setAttribute('data-view', isAdmin ? 'admin' : 'public');

    // 권한 게이트
    if (def.perm && !C.perms.can(def.perm)) {
      renderHeader('관리자', true);
      renderNav(def, parsed.path, parsed.query);
      renderAdminTabs(null);
      main.innerHTML = '<div class="empty" style="margin-top:20px"><div class="e-ico">🔒</div><div class="e-t">관리 권한이 없습니다</div>' +
        '<div class="e-s">이 화면은 <b>' + C.util.esc(C.perms.labels[def.perm] || def.perm) + '</b> 권한이 있어야 열립니다.<br>' +
        (C.auth.isLoggedIn() ? '권한은 관리자 → 회원·권한에서 조정할 수 있어요.' : '로그인 후 다시 시도해 주세요.') + '</div>' +
        (C.auth.isLoggedIn() ? '' : '<button class="btn primary small" style="margin-top:14px" id="needLogin">로그인</button>') +
        '<button class="btn outline small" style="margin-top:14px;margin-left:6px" onclick="location.hash=\'#/home\'">홈으로</button></div>';
      var nl = document.getElementById('needLogin');
      if (nl) nl.addEventListener('click', openLogin);
      window.scrollTo(0, 0);
      return;
    }

    var gateMenu = menuGate(parsed.path, match.params[0]);
    if (gateMenu) {
      renderHeader(gateMenu.title, true);
      renderNav(def, parsed.path, parsed.query);
      renderAdminTabs(null);
      main.innerHTML = '<div class="empty" style="margin-top:20px"><div class="e-ico">🔒</div><div class="e-t">회원 전용 메뉴입니다</div>' +
        '<div class="e-s">「' + C.util.esc(gateMenu.title) + '」 메뉴는 ' +
        (gateMenu.access_mode === 'roles' ? '지정된 등급' : '로그인한 회원') + '만 볼 수 있어요.</div>' +
        (C.auth.isLoggedIn() ? '' : '<button class="btn primary small" style="margin-top:14px" id="gateLogin">로그인</button>') +
        '<button class="btn outline small" style="margin-top:14px;margin-left:6px" onclick="location.hash=\'#/home\'">홈으로</button></div>';
      var gl = document.getElementById('gateLogin');
      if (gl) gl.addEventListener('click', openLogin);
      window.scrollTo(0, 0);
      return;
    }

    var viewFn = C.views[def.view];
    var BUILTIN = { adminHome: 1, more: 1, page: 1 };
    if (!viewFn && !BUILTIN[def.view]) {
      main.innerHTML = '<div class="empty"><div class="e-t">화면을 준비하지 못했습니다</div><div class="e-s">' + C.util.esc(def.view) + '</div></div>';
      return;
    }

    // 헤더 문구
    var subtitle = '';
    var showBack = false;
    if (def.view === 'home' || def.view === 'more') subtitle = '';
    if (def.view === 'board') {
      var b = C.boards.byId(match.params[0]);
      app.currentBoardId = match.params[0];
      subtitle = b ? b.title : '협회 게시판';
      showBack = true;
    } else if (def.view === 'post') {
      subtitle = '게시글';
      showBack = true;
    } else if (def.view === 'tournament') { subtitle = '대회 안내'; showBack = true; }
    else if (def.view === 'sangju') { subtitle = '상주대회'; showBack = true; }
    else if (def.view === 'page') { subtitle = '페이지'; showBack = true; }
    else if (isAdmin) { subtitle = '관리자 센터'; showBack = true; }

    renderHeader(subtitle, showBack);
    renderNav(def, parsed.path, parsed.query);
    renderAdminTabs(def.view);

    var params = { board: parsed.query.board, t: parsed.query.t, id: match.params[0] };
    try {
      if (def.view === 'adminHome') await renderAdminHome(main);
      else if (def.view === 'more') renderMore(main);
      else if (def.view === 'page') renderPageStub(main, match.params[0]);
      else await viewFn(main, match.params[0], params);
    } catch (e) {
      console.error(e);
      main.innerHTML = '<div class="empty"><div class="e-ico">⚠️</div><div class="e-t">화면을 그리지 못했습니다</div><div class="e-s">' + C.util.esc(e.message || '') + '</div>' +
        '<button class="btn outline small" style="margin-top:14px" onclick="location.reload()">새로고침</button></div>';
    }
    if (token !== app.renderToken) return;
    window.scrollTo(0, 0);
  }

  /* ---------------- 더보기 ---------------- */
  function renderMore(main) {
    var menus = C.menus.navItems('all').filter(function (m) { return !m.parent_id; });
    var s = C.state.site || {};
    var html = '<div class="page-title">전체 메뉴</div><p class="page-sub">' + C.util.esc(s.site_subtitle || '') + '</p>';
    html += '<div class="card tight" style="padding:4px 18px">';
    if (!menus.length) {
      html += '<div class="empty" style="background:transparent;padding:24px 0"><div class="e-s">표시할 메뉴가 없습니다.</div></div>';
    }
    menus.forEach(function (m) {
      html += '<button type="button" class="list-row" data-link="' + C.util.esc(C.menus.resolveLink(m)) + '">' +
        '<span class="mico" style="width:36px;height:36px;border-radius:10px;background:#f2f4f6;display:grid;place-items:center;font-size:17px;flex:none">' + C.util.esc(m.icon || '📌') + '</span>' +
        '<span class="grow"><span class="t">' + C.util.esc(m.title) + '</span>' +
        '<span class="s">' + C.util.esc(describeMenu(m)) + '</span></span><span class="chev">›</span></button>';
      C.menus.childrenOf(m.id).forEach(function (k) {
        if (!C.menus.isAccessible(k) || !k.is_visible) return;
        html += '<button type="button" class="list-row" data-link="' + C.util.esc(C.menus.resolveLink(k)) + '" style="padding-left:26px">' +
          '<span class="grow"><span class="t" style="font-size:14px">↳ ' + C.util.esc(k.icon || '') + ' ' + C.util.esc(k.title) + '</span>' +
          '<span class="s">' + C.util.esc(describeMenu(k)) + '</span></span><span class="chev">›</span></button>';
      });
    });
    html += '</div>';

    // 계정
    html += '<div class="section-head"><h2>내 계정</h2></div><div class="card">';
    if (C.auth.isLoggedIn()) {
      var nm = (C.state.profile && C.state.profile.name) || (C.state.user && C.state.user.name) || '회원';
      html += '<div style="display:flex;align-items:center;gap:12px">' +
        '<span class="avatar" style="width:44px;height:44px;background:var(--blue-soft);color:var(--blue)">' + C.util.esc(nm.slice(0, 1)) + '</span>' +
        '<div style="flex:1"><div style="font-size:16px;font-weight:800">' + C.util.esc(nm) + '</div>' +
        '<div style="font-size:12.5px;color:var(--sub);font-weight:600;margin-top:2px">' + C.util.esc(C.perms.roleName(C.state.roleKey)) + (C.state.user && C.state.user.preview ? ' · 미리보기' : '') + '</div></div>' +
        '<button class="btn outline small" id="moreAccount">관리</button></div>';
      if (C.perms.isAdmin()) {
        html += '<button class="btn primary block" id="moreAdmin" style="margin-top:14px">🛠 관리자 센터</button>';
      }
    } else {
      html += '<div style="font-size:14px;color:var(--sub);font-weight:600;line-height:1.6">로그인하면 게시글 작성·댓글·회원 전용 메뉴를 쓸 수 있어요.</div>' +
        '<button class="btn primary block" id="moreLogin" style="margin-top:12px">로그인</button>';
    }
    html += '</div>';

    html += '<div class="section-head"><h2>안내</h2></div><div class="card" style="font-size:13px;color:var(--sub);font-weight:600;line-height:1.7">' +
      '통영시볼링협회 모바일 홈페이지' + (C.state.mode === 'preview'
        ? '<br><span style="color:var(--amber)">테스트 미리보기 모드입니다. 바꾼 내용은 이 브라우저에만 저장되고, Supabase에는 아직 저장되지 않습니다.</span>'
        : '<br>데이터는 Supabase에 안전하게 저장됩니다.') + '</div>';

    main.innerHTML = html;
    C.util.qsa('[data-link]', main).forEach(function (b) {
      b.addEventListener('click', function () { C.app.go(b.getAttribute('data-link')); });
    });
    var ml = document.getElementById('moreLogin'); if (ml) ml.addEventListener('click', openLogin);
    var ma = document.getElementById('moreAccount'); if (ma) ma.addEventListener('click', openAccount);
    var mad = document.getElementById('moreAdmin'); if (mad) mad.addEventListener('click', function () { C.app.go('#/admin'); });
  }

  function describeMenu(m) {
    if (m.link_type === 'board') {
      var b = C.boards.byId(m.target_id);
      return b ? C.boards.typeMeta(b.board_type).label : '게시판';
    }
    if (m.link_type === 'tournament') return '대회 일정 · 운영 화면';
    if (m.link_type === 'sangju') return '2027 1분기 준비중 · 2026 4분기 기록';
    if (m.link_type === 'home') return '홈 화면';
    if (m.link_type === 'url') return m.target_id || '외부 링크';
    return '페이지';
  }

  function renderPageStub(main, pageId) {
    var menu = (C.state.menus || []).filter(function (m) { return m.link_type === 'page' && (m.target_id === pageId || m.id === pageId); })[0];
    main.innerHTML = '<div class="page-title">' + C.util.esc(menu ? menu.title : '페이지') + '</div>' +
      '<div class="empty" style="margin-top:8px"><div class="e-ico">📄</div><div class="e-t">아직 연결된 화면이 없습니다</div>' +
      '<div class="e-s">이 메뉴는 페이지형으로 만들어졌지만 내용이 연결되지 않았어요.<br>관리자 → 메뉴 관리에서 게시판·대회·외부 링크로 연결하거나, 게시판을 새로 만들어 주세요.</div>' +
      (C.perms.can('site_edit') ? '<button class="btn primary small" style="margin-top:14px" id="stubEdit">메뉴 관리로 이동</button>' : '') + '</div>';
    var se = document.getElementById('stubEdit');
    if (se) se.addEventListener('click', function () { C.app.go('#/admin/menus'); });
  }

  /* ---------------- 관리자 대시보드 ---------------- */
  async function renderAdminHome(main) {
    var counts = { menus: (C.state.menus || []).length, boards: (C.state.boards || []).length, posts: '-', members: '-', tours: (C.state.tournaments || []).length };
    try { var posts = await C.db.select('cms_posts', { limit: 1000 }); counts.posts = posts.length; } catch (e) { }
    try { var mem = await C.members.load(); counts.members = mem.length; } catch (e) { }

    var modeNote = C.state.mode === 'preview'
      ? '<div class="note amber"><b>테스트 미리보기 모드</b> · Supabase에 <code>cms_*</code> 테이블이 아직 없어(SQL 적용 대기) 모든 관리 기능이 이 브라우저에서 동작합니다. 바꾼 내용은 이 기기에만 저장돼요. SQL을 적용하면 같은 화면이 실제 DB에 저장됩니다.</div>'
      : '<div class="note"><b>Supabase 연결됨</b> · 메뉴·게시판·권한·홈 설정이 실제 cms_* 테이블에 저장되고, DB RLS가 권한을 함께 검증합니다.</div>';

    var cards = [
      { href: '#/admin/menus', icon: '🧭', title: '동적 메뉴', sub: '추가 · 순서 · 모바일/PC · 접근 등급', perm: 'site_edit', key: 'menus' },
      { href: '#/admin/boards', icon: '🧩', title: '게시판', sub: '공지 · 일반 · 사진 · 자료실', perm: 'site_edit', key: 'boards' },
      { href: '#/admin/posts', icon: '📝', title: '글 관리', sub: '고정 · 숨김 · 수정 · 삭제', perm: 'site_edit', key: 'posts' },
      { href: '#/admin/roles', icon: '🛡', title: '회원 · 권한', sub: '6등급 + 11종 세부 권한', perm: 'member_manage', key: 'members' },
      { href: '#/admin/clubs', icon: '🎳', title: '클럽 관리', sub: '클럽 추가 · 수정 · 숨기기', perm: 'member_manage' },
      { href: '#/admin/site', icon: '🎨', title: '홈페이지 편집', sub: '배너 · 바로가기 · 메인 블록', perm: 'site_edit' },
      { href: '#/admin/tournaments', icon: '🏆', title: '대회', sub: '대회 생성 · 운영 화면 연결', perm: 'tournament_manage', key: 'tours' },
      { href: '#/sangju', icon: '🎳', title: '상주대회', sub: '2027 1분기 설정 · 4분기 기록', perm: 'tournament_manage' },
      { href: '#/admin/audit', icon: '📜', title: '활동 로그', sub: '누가 언제 무엇을 바꿨는지', perm: 'member_manage' }
    ].filter(function (c) { return C.perms.can(c.perm); });

    var html = '<div class="admin-head"><h2>관리자 대시보드</h2>' +
      '<button class="btn outline small" id="viewSite">홈페이지 보기 ↗</button>' +
      '<p class="desc">개발자 없이 메뉴·게시판·회원·권한·홈 화면을 직접 운영하는 통합 CMS입니다.</p></div>' +
      modeNote +
      '<div class="stat-grid">' +
      '<div class="stat"><div class="k">메뉴</div><div class="v">' + counts.menus + '</div><div class="d">동적 메뉴</div></div>' +
      '<div class="stat"><div class="k">게시판</div><div class="v">' + counts.boards + '</div><div class="d">게시글 ' + counts.posts + '</div></div>' +
      '<div class="stat"><div class="k">회원</div><div class="v">' + counts.members + '</div><div class="d">영구 계정 유지</div></div>' +
      '<div class="stat"><div class="k">대회</div><div class="v">' + counts.tours + '</div><div class="d">운영 모듈 연동</div></div>' +
      '<div class="stat"><div class="k">내 등급</div><div class="v" style="font-size:16px">' + C.util.esc(C.perms.roleName(C.state.roleKey)) + '</div><div class="d">권한 ' + C.CONFIG.PERM_KEYS.filter(function (k) { return C.perms.can(k); }).length + '/11</div></div>' +
      '<div class="stat"><div class="k">데이터</div><div class="v" style="font-size:16px">' + (C.state.mode === 'preview' ? '미리보기' : '연결됨') + '</div><div class="d">' + (C.state.mode === 'preview' ? 'SQL 적용 대기' : 'Supabase') + '</div></div>' +
      '</div>' +
      '<div class="section-head"><h2>관리 메뉴</h2></div>' +
      '<div class="admin-grid">' + cards.map(function (c) {
        return '<button type="button" class="card menu-item" data-href="' + c.href + '" style="text-align:left">' +
          '<span class="menu-ico" style="background:var(--blue-soft);color:var(--blue);font-size:18px">' + c.icon + '</span>' +
          '<span class="grow"><span class="t">' + c.title + '</span><span class="s">' + c.sub + '</span></span>' +
          '<span class="chev">›</span></button>';
      }).join('') + '</div>' +
      '<div class="section-head"><h2>바로가기</h2></div>' +
      '<div class="card"><div class="btn-row" style="flex-wrap:wrap">' +
      '<button class="btn outline small" id="goHome">홈 화면</button>' +
      '<button class="btn outline small" id="goBoards">게시판 보기</button>' +
      '<button class="btn outline small" id="goTour">대회 보기</button>' +
      '<button class="btn outline small" id="goSangju">상주대회</button>' +
      (C.state.mode === 'preview' ? '<button class="btn outline small" id="goReset">미리보기 초기화</button>' : '') +
      '</div></div>' +
      (C.state.mode === 'live' && !(C.state.menus || []).length
        ? '<div class="card" style="margin-top:12px"><div style="font-weight:800">CMS 초기 데이터가 비어 있습니다</div><p style="font-size:13px;color:var(--sub);margin-top:6px">기본 메뉴·게시판·홈 블록을 한 번에 만들 수 있어요. 기존 진우볼링 테이블은 건드리지 않습니다.</p><button class="btn primary small" id="seedNow" style="margin-top:10px">기본 데이터 생성</button></div>'
        : '');

    main.innerHTML = html;
    C.util.qsa('[data-href]', main).forEach(function (b) {
      b.addEventListener('click', function () { C.app.go(b.getAttribute('data-href')); });
    });
    document.getElementById('viewSite').addEventListener('click', function () { C.app.go('#/home'); });
    document.getElementById('goHome').addEventListener('click', function () { C.app.go('#/home'); });
    document.getElementById('goBoards').addEventListener('click', function () {
      var b = (C.state.boards || [])[0];
      C.app.go(b ? '#/board/' + b.id : '#/home');
    });
    document.getElementById('goTour').addEventListener('click', function () { C.app.go('#/tournament'); });
    document.getElementById('goSangju').addEventListener('click', function () { C.app.go('#/sangju'); });
    var gr = document.getElementById('goReset');
    if (gr) gr.addEventListener('click', async function () {
      var ok = await C.confirm({ title: '미리보기 초기화', message: '이 브라우저의 미리보기 데이터를 처음 상태로 되돌립니다.', confirmText: '초기화', danger: true });
      if (!ok) return;
      C.resetPreview(); await C.layout.load(); C.app.refresh(); C.toast('초기화했어요');
    });
    var sn = document.getElementById('seedNow');
    if (sn) sn.addEventListener('click', async function () {
      try { var r = await C.seedInitialData(); C.toast('기본 데이터 생성 완료 (메뉴 ' + r.menus + ' · 게시판 ' + r.boards + ')'); C.app.refresh(); }
      catch (e) { C.toast('생성 실패: ' + e.message); }
    });
  }

  /* ---------------- 로그인 / 계정 ---------------- */
  function openLogin() {
    if (C.auth.isLoggedIn()) { openAccount(); return; }
    if (C.state.mode === 'preview') {
      C.sheet({
        title: '테스트 로그인',
        subtitle: '미리보기 모드 · SQL 적용 대기',
        body: '<div class="note amber" style="margin:0 0 14px"><b>지금은 미리보기입니다.</b> 여기서 바꾼 내용은 실제 협회 홈페이지에 저장되지 않고 이 기기에만 남습니다. 실제 계정 로그인 대신 <b>테스트 관리자</b>로 화면만 둘러볼 수 있어요.</div>' +
          '<div class="card plain" style="background:#f8f9fb"><div style="font-size:13.5px;font-weight:700">테스트 관리자 권한</div>' +
          '<div style="font-size:12.5px;color:var(--sub);margin-top:5px;font-weight:600">최고 관리자 · 11종 권한 전체 · 메뉴/게시판/회원/홈/대회 모두 사용</div></div>',
        footer: '<button class="btn primary" id="pvLogin">테스트 관리자로 시작</button>',
        onMount: function (bodyEl, root) {
          document.getElementById('pvLogin').addEventListener('click', function () {
            C.auth.previewSignIn();
            C.closeSheet();
            C.app.refresh();
            C.toast('테스트 관리자로 로그인했어요');
          });
        }
      });
      return;
    }
    C.sheet({
      title: '로그인',
      subtitle: '기존 상주 계정 그대로 로그인',
      body: '<div class="field"><label for="lgClub">클럽 (관리자 이메일 로그인은 비워두세요)</label><select class="input" id="lgClub"><option value="">선택 안 함</option>' + ['임팩트','온누리','유니크','예스','핀플로우','나포리','브루클린','조이','허리케인','볼매','피닉스'].map(function(c){return '<option>'+c+'</option>';}).join('') + '</select></div>' +
        '<div class="field"><label for="lgEmail">이름 (관리자는 이메일)</label><input class="input" id="lgEmail" autocomplete="username" placeholder="이름 또는 관리자 이메일"></div>' +
        '<div class="field"><label for="lgPw">비밀번호</label><input class="input" id="lgPw" type="password" autocomplete="current-password" placeholder="비밀번호"></div>' +
        '<div id="lgErr" class="note red hidden" style="margin-top:4px"></div>' +
        '<p class="hint">계정은 기존 진우볼링 회원 계정과 같은 Supabase Auth를 사용합니다. 비밀번호를 잊으셨다면 협회 관리자에게 문의해 주세요.</p>',
      footer: '<button class="btn primary" id="lgSubmit">로그인</button>',
      onMount: function (bodyEl, root) {
        var btn = document.getElementById('lgSubmit');
        var err = document.getElementById('lgErr');
        async function submit() {
          var email = document.getElementById('lgEmail').value.trim();
          var pw = document.getElementById('lgPw').value;
          var club=document.getElementById('lgClub').value;
          if (!email || !pw) { err.textContent = '이름과 비밀번호를 입력해 주세요'; err.classList.remove('hidden'); return; }
          if (!club && email.indexOf('@')<0) { err.textContent = '클럽을 먼저 선택해 주세요. (관리자만 이메일로 로그인)'; err.classList.remove('hidden'); return; }
          if (club && email.indexOf('@')<0) email=C.clubEmail(club,email);
          btn.disabled = true; btn.textContent = '로그인 중…'; err.classList.add('hidden');
          try {
            await C.auth.signIn(email, pw);
            C.closeSheet();
            C.app.refresh();
            C.toast('로그인했어요');
          } catch (e) {
            err.textContent = e.message || '로그인에 실패했습니다';
            err.classList.remove('hidden');
            btn.disabled = false; btn.textContent = '로그인';
          }
        }
        btn.addEventListener('click', submit);
        document.getElementById('lgPw').addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      }
    });
  }

  function openAccount() {
    var nm = (C.state.profile && C.state.profile.name) || (C.state.user && C.state.user.name) || '회원';
    var allowed = C.CONFIG.PERM_KEYS.filter(function (k) { return C.perms.can(k); });
    C.sheet({
      title: '내 계정',
      body: '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">' +
        '<span class="avatar" style="width:48px;height:48px;background:var(--blue-soft);color:var(--blue)">' + C.util.esc(nm.slice(0, 1)) + '</span>' +
        '<div><div style="font-size:17px;font-weight:800">' + C.util.esc(nm) + '</div>' +
        '<div style="font-size:12.5px;color:var(--sub);font-weight:600;margin-top:2px">' + C.util.esc(C.perms.roleName(C.state.roleKey)) +
        (C.state.user && C.state.user.preview ? ' · 미리보기 관리자' : '') + '</div></div></div>' +
        '<div style="font-size:12px;font-weight:800;color:var(--sub);margin-bottom:6px">내 세부 권한</div>' +
        '<div class="chips" style="margin:0">' + C.CONFIG.PERM_KEYS.map(function (k) {
          return '<span class="tag ' + (C.perms.can(k) ? 'green' : '') + '" style="opacity:' + (C.perms.can(k) ? '1' : '.5') + '">' + C.perms.labels[k] + '</span>';
        }).join('') + '</div>',
      footer: (C.perms.isAdmin() ? '<button class="btn outline" id="acAdmin">관리자 센터</button>' : '') +
        '<button class="btn danger" id="acLogout">로그아웃</button>',
      onMount: function (bodyEl, root) {
        var aa = document.getElementById('acAdmin');
        if (aa) aa.addEventListener('click', function () { C.closeSheet(); C.app.go('#/admin'); });
        document.getElementById('acLogout').addEventListener('click', async function () {
          if (!(await C.confirm({ title: '로그아웃', message: '로그아웃할까요?', confirmText: '로그아웃' }))) return;
          await C.auth.signOut();
          C.closeSheet();
          C.app.refresh();
          C.toast('로그아웃했어요');
        });
      }
    });
  }

  /* ---------------- 공개 API ---------------- */
  app.go = function (hash) {
    if (!hash) hash = '#/home';
    if (/^https?:\/\//.test(hash)) { window.open(hash, '_blank', 'noopener'); return; }
    if (location.hash === hash) render();
    else location.hash = hash;
  };
  app.refresh = function () { render(); };
  app.refreshLayout = function () { renderHeader(headerSubtitle(), isSubRoute()); renderNav(app.route && app.route.def, parseHash().path, parseHash().query); };
  function headerSubtitle() {
    if (!app.route) return '';
    var v = app.route.def.view;
    if (v === 'home' || v === 'more') return '';
    if (v === 'board') { var b = C.boards.byId(app.currentBoardId); return b ? b.title : '협회 게시판'; }
    if (v === 'post') return '게시글';
    if (v === 'tournament') return '대회 안내';
    if (v === 'sangju') return '상주대회';
    if (v === 'page') return '페이지';
    if (app.route.def.admin) return '관리자 센터';
    return '';
  }
  function isSubRoute() { return !!(app.route && app.route.def.view !== 'home'); }
  app.openLogin = openLogin;
  C.app = app;

  /* ---------------- 부팅 ---------------- */
  document.addEventListener('DOMContentLoaded', async function () {
    var strip = document.getElementById('modeStrip');
    var stripText = document.getElementById('modeStripText');
    document.getElementById('backBtn').addEventListener('click', function () {
      if (app.route && app.route.def.admin) {
        C.app.go(location.hash === '#/admin' ? '#/home' : '#/admin');
      } else if ((app.navCount || 0) > 1) history.back();
      else C.app.go('#/home');
    });
    document.getElementById('authBtn').addEventListener('click', function () {
      if (C.auth.isLoggedIn()) openAccount(); else openLogin();
    });

    try {
      await C.auth.boot();
    } catch (e) {
      console.error('boot failed', e);
    }
    if (C.state.mode === 'preview') {
      strip.hidden = false;
      strip.classList.remove('live');
      stripText.textContent = C.state.modeReason === 'offline'
        ? '미리보기 · 연결 안 됨 — 바꾼 내용은 저장되지 않습니다'
        : '미리보기 · 실제 저장 안 됨 (이 기기에만 임시 저장)';
    } else {
      strip.hidden = true;
    }

    C.bus.on('auth', function () {
      if (app.route) { renderHeader(headerSubtitle(), isSubRoute()); }
    });
    C.bus.on('layout', function () {
      if (app.route) { renderHeader(headerSubtitle(), isSubRoute()); renderNav(app.route.def, parseHash().path, parseHash().query); }
    });
    window.addEventListener('hashchange', render);
    if (!location.hash) location.hash = '#/home';
    render();
  });
})();
