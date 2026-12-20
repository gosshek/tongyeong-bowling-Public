/* =========================================================================
 * 홈 화면 편집 · 대회 연동 · 활동 로그 (js/cms-home.js)
 * - 공개 홈: cms_site_settings + cms_home_blocks 순서/공개여부에 따라 렌더링
 * - 관리자: 사이트 제목·소개·로고·배너·공지 노출, 바로가기, 메인 블록 편집
 * - 대회: cms_tournaments 생성/수정/삭제 + 기존 대회 운영 화면 연결
 * - 로그: cms_audit_logs 조회·검색·전체 백업(JSON) 내려받기
 * ========================================================================= */
(function () {
  'use strict';
  var C = window.CMS;

  var STATUS = {
    draft: { label: '준비중', cls: 'gray' },
    open: { label: '접수중', cls: 'amber' },
    closed: { label: '접수마감', cls: 'red' },
    finished: { label: '종료', cls: 'green' }
  };
  var ACTION_LABELS = {
    login: '로그인', logout: '로그아웃', menu_change: '메뉴 변경', post_change: '게시글 변경',
    perm_change: '권한 변경', tournament_change: '대회 변경', score_change: '점수 변경',
    backup_restore: '백업/복원', site_change: '홈 편집'
  };

  function blocks() {
    var list = (C.state.blocks || []).slice();
    if (!list.length) list = C.state.mode === 'preview' ? [] : [];
    return list.sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
  }
  function site() { return C.state.site || C.layout.defaultSite(); }
  function nextTournament() {
    var list = (C.state.tournaments || []).slice();
    var open = list.filter(function (t) { return t.status === 'open'; });
    return (open.length ? open : list)[0] || null;
  }
  function noticeBoard() {
    return (C.state.boards || []).filter(function (b) { return b.board_type === 'notice'; })[0] || null;
  }
  function boardTitle(id) {
    var b = (C.state.boards || []).filter(function (x) { return String(x.id) === String(id); })[0];
    return b ? b.title : '게시판';
  }
  async function latestPost(boardId) {
    try {
      var rows = await C.db.select('cms_posts', { eq: { board_id: boardId, is_hidden: false }, order: { col: 'created_at', asc: false }, limit: 20 });
      rows.sort(function (a, b) { if (!!a.is_pinned !== !!b.is_pinned) return a.is_pinned ? -1 : 1; return new Date(b.created_at) - new Date(a.created_at); });
      return rows;
    } catch (e) { return []; }
  }

  function esc(v) { return C.util.esc(v); }

  /* ---------------- 공개 홈 ---------------- */
  async function renderHome(root) {
    var s = site();
    var bs = blocks().filter(function (b) { return b.is_visible !== false; });
    var parts = [];

    if (s.banner_url && /^https:\/\//.test(s.banner_url)) {
      parts.push('<div class="card" style="padding:0;overflow:hidden;margin-bottom:12px"><img loading="lazy" decoding="async" src="' + esc(s.banner_url) + '" alt="메인 배너" style="width:100%;display:block;object-fit:cover;max-height:220px"></div>');
    }
    if (!bs.length) {
      parts.push('<div class="empty"><div class="e-ico">🧱</div><div class="e-t">홈 화면이 비어 있습니다</div><div class="e-s">' +
        (C.perms.can('site_edit') ? '관리자 → 홈페이지 편집에서 메인 블록을 켜 주세요.' : '협회 관리자가 화면을 준비하고 있습니다.') + '</div>' +
        (C.perms.can('site_edit') ? '<button class="btn primary small" style="margin-top:14px" id="homeEditEmpty">홈페이지 편집</button>' : '') + '</div>');
    }

    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      var cfg = b.config || {};
      if (b.block_type === 'event_card') {
        var t = nextTournament();
        var title = cfg.title || (t && t.title) || '대회 안내';
        var sub = cfg.sub || (t ? (t.event_date || '') + (t.venue ? ' · ' + t.venue : '') : '');
        var badge = cfg.badge || (t ? (STATUS[t.status] || STATUS.open).label : '안내');
        var link = cfg.link || '#/tournament';
        parts.push('<button type="button" class="hero-card" style="margin:0 0 12px;box-shadow:var(--shadow)" data-link="' + esc(link) + '">' +
          '<span><span class="t">' + esc(title) + '</span><span class="s">' + esc(sub) + '</span></span>' +
          '<span class="badge ' + (t && t.status === 'open' ? 'amber' : '') + '">' + esc(badge) + '</span></button>');
      } else if (b.block_type === 'notice') {
        if (s.show_notice === false) continue;
        var nb = noticeBoard();
        var posts = nb ? await latestPost(nb.id) : [];
        var notice = posts[0];
        if (notice) {
          parts.push('<button type="button" class="card notice" data-link="#/post/' + esc(notice.id) + '">' +
            '<span class="badge amber">공지</span><span><span class="t">' + esc(notice.title) + '</span>' +
            '<span class="s">' + esc((notice.content || '').split('\n')[0].slice(0, 60)) + '</span></span></button>');
        }
      } else if (b.block_type === 'progress') {
        var items = cfg.items || [];
        if (!items.length) continue;
        parts.push('<div class="section-head"><h2>' + esc(b.title || '접수 현황') + '</h2><span class="side muted">' + esc(cfg.note || '실시간') + '</span></div>' +
          '<div class="card">' + items.map(function (it) {
            var pct = it.max ? Math.min(100, Math.round((it.cur || 0) / it.max * 100)) : 0;
            var num = it.hideMax ? (it.cur || 0) + (it.unit || '') : (it.cur || 0) + ' / ' + (it.max || 0) + (it.unit || '');
            return '<div class="prog-row"><div class="prog-label"><span>' + esc(it.name) + '</span><span class="num">' + esc(num) + '</span></div>' +
              '<div class="bar"><i data-pct="' + pct + '"></i></div></div>';
          }).join('') + '</div>');
      } else if (b.block_type === 'shortcuts') {
        var items2 = s.shortcuts || [];
        if (!items2.length) continue;
        parts.push('<div class="section-head"><h2>' + esc(b.title || '바로가기') + '</h2></div>' +
          '<div class="quick">' + items2.map(function (q, idx) {
            return '<button type="button" data-link="' + esc(q.link || '#/home') + '">' +
              '<span class="ball icon" style="background:' + (/^#[0-9a-fA-F]{3,8}$/.test(q.color || '') ? q.color : '#2f7de1') + '">' + esc(q.icon || '🎳') + '</span>' +
              '<span>' + esc(q.label || '') + '</span></button>';
          }).join('') + '</div>');
      } else if (b.block_type === 'live_rank') {
        var ranks = cfg.items || [];
        if (!ranks.length) continue;
        parts.push('<div class="section-head"><h2>' + esc(b.title || '실시간 순위') + '</h2><span class="side ' + (cfg.note ? 'muted' : 'live') + '">' + esc(cfg.note || 'LIVE') + '</span></div>' +
          '<div class="card">' + ranks.map(function (r, idx) {
            var cls = idx === 0 ? 'g' : idx === 1 ? 's' : idx === 2 ? 'b' : '';
            return '<div class="rank-row"><span class="medal ' + cls + '">' + esc(r.rank || idx + 1) + '</span>' +
              '<span class="name">' + esc(r.name) + '</span><span class="score">' + (typeof r.score === 'number' ? r.score.toLocaleString() + '점' : esc(r.score)) + '</span></div>';
          }).join('') + '</div>');
      } else if (b.block_type === 'board_feed') {
        var bid = cfg.board_id || ((C.state.boards || [])[0] || {}).id;
        if (!bid) continue;
        var feed = await latestPost(bid);
        feed = feed.slice(0, cfg.limit || 2);
        if (!feed.length) continue;
        parts.push('<div class="section-head"><h2>' + esc(b.title || boardTitle(bid)) + '</h2><span class="side" data-link="#/board/' + esc(bid) + '" style="cursor:pointer">전체보기</span></div>' +
          '<div class="card list-card" style="padding:4px 18px">' + feed.map(function (p) {
            return '<button type="button" class="list-row" data-link="#/post/' + esc(p.id) + '">' +
              '<span class="grow"><span class="t">' + (p.is_pinned ? '📌 ' : '') + esc(p.title) + '</span>' +
              '<span class="s">' + esc(boardTitle(p.board_id)) + ' · ' + C.util.relTime(p.created_at) + '</span></span>' +
              '<span class="chev">›</span></button>';
          }).join('') + '</div>');
      }
    }

    // 관리자용 빠른 진입
    if (C.perms.can('site_edit')) {
      parts.push('<div style="height:14px"></div><button class="btn outline block" data-link="#/admin">🛠 관리자 센터</button>');
    }
    root.innerHTML = '<div class="screen">' + parts.join('') + '</div>';

    C.util.qsa('[data-link]', root).forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        var link = b.getAttribute('data-link');
        if (/^https?:\/\//.test(link)) window.open(link, '_blank', 'noopener');
        else C.app.go(link);
      });
    });
    var he = C.util.qs('#homeEditEmpty', root); if (he) he.addEventListener('click', function () { C.app.go('#/admin/site'); });
    requestAnimationFrame(function () {
      C.util.qsa('.bar i', root).forEach(function (i) { i.style.width = (i.getAttribute('data-pct') || 0) + '%'; });
    });
  }

  /* ---------------- 관리자: 홈 편집 ---------------- */
  async function renderAdminSite(root) {
    var s = C.util.clone(site());
    root.innerHTML =
      '<div class="admin-head"><h2>홈페이지 편집</h2>' +
      '<p class="desc">제목·소개·로고·배너, 바로가기, 메인 블록 순서와 공개 여부를 관리자 화면에서 직접 바꿉니다. 저장하면 홈에 바로 반영돼요.</p></div>' +
      '<div class="admin-grid">' +
      '<div class="card"><div class="section-head" style="margin-top:0"><h2>사이트 정보</h2></div>' +
      '<div class="field"><label for="stTitle">홈페이지 제목</label><input class="input" id="stTitle" value="' + esc(s.site_title) + '" maxlength="30"></div>' +
      '<div class="field"><label for="stSub">소개 문구</label><input class="input" id="stSub" value="' + esc(s.site_subtitle) + '" maxlength="60"></div>' +
      '<div class="field"><label for="stLogo">로고 이미지 주소</label><input class="input" id="stLogo" value="' + esc(s.logo_url || '') + '" placeholder="https://... 또는 비워두기">' +
      '<div class="thumb" id="stLogoPrev">' + (s.logo_url ? '<img src="' + esc(s.logo_url) + '" alt="">' : '로고 미리보기') + '</div></div>' +
      '<div class="field"><label for="stBanner">메인 배너 이미지 주소</label><input class="input" id="stBanner" value="' + esc(s.banner_url || '') + '" placeholder="https://...">' +
      '<div class="thumb" id="stBannerPrev">' + (s.banner_url ? '<img src="' + esc(s.banner_url) + '" alt="">' : '배너 미리보기') + '</div></div>' +
      '<div class="check-row"><div><div class="ct">공지사항 노출</div><div class="cs">홈 상단에 최신 공지를 보여줍니다</div></div>' +
      '<button type="button" class="switch ' + (s.show_notice !== false ? 'on' : '') + '" id="stNotice"></button></div>' +
      '<button class="btn primary block" id="stSave" style="margin-top:14px">사이트 정보 저장</button></div>' +

      '<div class="card"><div class="section-head" style="margin-top:0"><h2>바로가기</h2>' +
      '<button class="link-btn" id="scAdd">+ 추가</button></div>' +
      '<div id="scList"></div>' +
      '<p class="hint" style="margin-top:8px">링크 예: <code>#/board/게시판ID</code>, <code>#/tournament</code>, <code>https://...</code></p>' +
      '<button class="btn primary block" id="scSave" style="margin-top:12px">바로가기 저장</button></div>' +
      '</div>' +

      '<div class="section-head"><h2>메인 블록</h2><span class="side muted">순서 · 공개</span></div>' +
      '<div class="note">블록을 끄면 홈에서 사라지고, 위로/아래로 버튼으로 순서를 바꿀 수 있어요. 게시판 피드 블록은 표시할 게시판을 고를 수 있습니다.</div>' +
      '<div class="card" style="padding:4px 16px" id="blkList"></div>' +
      '<div style="height:12px"></div><button class="btn primary block" id="blkSave">블록 설정 저장</button>';

    var shortcuts = (s.shortcuts || []).map(function (x) { return C.util.clone(x); });
    var blist = blocks().map(function (b) { return C.util.clone(b); });

    function drawShortcuts() {
      var box = C.util.qs('#scList', root);
      if (!shortcuts.length) { box.innerHTML = '<div class="empty" style="background:transparent;padding:16px 0"><div class="e-s">바로가기가 없습니다. 추가해 보세요.</div></div>'; return; }
      box.innerHTML = shortcuts.map(function (sc, i) {
        return '<div class="mini-row" data-sc="' + i + '">' +
          '<input class="input" data-sc-icon="' + i + '" value="' + esc(sc.icon || '🎳') + '" style="width:52px;min-height:40px;text-align:center;padding:6px;font-size:17px" aria-label="아이콘">' +
          '<input class="input" data-sc-label="' + i + '" value="' + esc(sc.label || '') + '" placeholder="이름" style="flex:1;min-height:40px;padding:8px 10px;font-size:13px">' +
          '<input type="color" data-sc-color="' + i + '" value="' + esc(sc.color || '#2f7de1') + '" style="width:34px;height:34px;border:0;background:none;padding:0;flex:none" aria-label="색상">' +
          '<button type="button" class="icon-btn danger" data-sc-del="' + i + '" aria-label="삭제">🗑</button>' +
          '<input class="input" data-sc-link="' + i + '" value="' + esc(sc.link || '') + '" placeholder="#/board/..." style="flex-basis:100%;min-height:38px;padding:8px 10px;font-size:12px">' +
          '</div>';
      }).join('');
      C.util.qsa('[data-sc-icon]', box).forEach(function (inp) { inp.addEventListener('input', function () { shortcuts[+inp.getAttribute('data-sc-icon')].icon = inp.value; }); });
      C.util.qsa('[data-sc-label]', box).forEach(function (inp) { inp.addEventListener('input', function () { shortcuts[+inp.getAttribute('data-sc-label')].label = inp.value; }); });
      C.util.qsa('[data-sc-link]', box).forEach(function (inp) { inp.addEventListener('input', function () { shortcuts[+inp.getAttribute('data-sc-link')].link = inp.value; }); });
      C.util.qsa('[data-sc-color]', box).forEach(function (inp) { inp.addEventListener('input', function () { shortcuts[+inp.getAttribute('data-sc-color')].color = inp.value; }); });
      C.util.qsa('[data-sc-del]', box).forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var sc = shortcuts[+btn.getAttribute('data-sc-del')];
          if (!(await C.confirm({ title: '바로가기 삭제', message: '「' + (sc.label || '바로가기') + '」를 지울까요? 저장하면 홈에서 사라집니다.', confirmText: '삭제', danger: true }))) return;
          shortcuts.splice(+btn.getAttribute('data-sc-del'), 1); drawShortcuts();
        });
      });
    }
    drawShortcuts();
    C.util.qs('#scAdd', root).addEventListener('click', function () {
      shortcuts.push({ icon: '🎳', label: '', color: '#2f7de1', link: '#/home' });
      drawShortcuts();
    });

    function drawBlocks() {
      var box = C.util.qs('#blkList', root);
      var names = { event_card: '대회 카드', notice: '공지', progress: '접수 현황', shortcuts: '바로가기', live_rank: '실시간 순위', board_feed: '게시판 피드' };
      if (!blist.length) {
        box.innerHTML = '<div class="empty" style="background:transparent;padding:20px 0"><div class="e-s">메인 블록이 없습니다.' +
          (C.state.mode === 'live' ? '<br>아래 「기본 데이터 생성」으로 CMS 초기 데이터를 넣을 수 있어요.' : '') + '</div></div>';
        return;
      }
      box.innerHTML = blist.map(function (b, i) {
        var cfg = b.config || {};
        return '<div class="menu-row" data-blk="' + i + '" style="align-items:flex-start;flex-wrap:wrap">' +
          '<span class="mico">' + (b.block_type === 'event_card' ? '🏆' : b.block_type === 'notice' ? '📢' : b.block_type === 'progress' ? '📊' : b.block_type === 'shortcuts' ? '🔗' : b.block_type === 'live_rank' ? '🏅' : '💬') + '</span>' +
          '<div class="mgrow"><div class="mt">' + esc(names[b.block_type] || b.block_type) + ' <span class="tag">' + b.block_type + '</span></div>' +
          '<div class="ms"><input class="input" data-blk-title="' + i + '" value="' + esc(b.title || '') + '" placeholder="블록 제목" style="min-height:36px;padding:6px 9px;font-size:12.5px;max-width:220px"></div>' +
          (b.block_type === 'board_feed' ? '<div class="ms"><select class="input" data-blk-board="' + i + '" style="min-height:36px;padding:6px 28px 6px 9px;font-size:12.5px;max-width:220px">' +
            (C.state.boards || []).map(function (bd) { return '<option value="' + bd.id + '"' + (bd.id === cfg.board_id ? ' selected' : '') + '>' + esc(bd.title) + '</option>'; }).join('') + '</select></div>' : '') +
          (b.block_type === 'event_card' ? '<div class="sublist" style="flex-basis:100%;display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
            '<input class="input" data-blk-cfg="' + i + '" data-key="title" value="' + esc(cfg.title || '') + '" placeholder="대회 카드 제목" style="min-height:36px;padding:6px 9px;font-size:12.5px">' +
            '<input class="input" data-blk-cfg="' + i + '" data-key="sub" value="' + esc(cfg.sub || '') + '" placeholder="일시 · 장소" style="min-height:36px;padding:6px 9px;font-size:12.5px">' +
            '<input class="input" data-blk-cfg="' + i + '" data-key="badge" value="' + esc(cfg.badge || '') + '" placeholder="배지 (예: 접수중)" style="min-height:36px;padding:6px 9px;font-size:12.5px">' +
            '<input class="input" data-blk-cfg="' + i + '" data-key="link" value="' + esc(cfg.link || '') + '" placeholder="링크 #/tournament" style="min-height:36px;padding:6px 9px;font-size:12.5px">' +
            '</div>' : '') +
          (b.block_type === 'progress' || b.block_type === 'live_rank' ? '<div class="ms"><span>표시값은 대회 모듈 연동 전까지 샘플입니다</span></div>' : '') +
          '</div>' +
          '<div class="acts" style="align-items:center">' +
          '<button class="icon-btn move-btn" data-blk-up="' + i + '">위로</button>' +
          '<button class="icon-btn move-btn" data-blk-down="' + i + '">아래로</button>' +
          '<button class="switch small ' + (b.is_visible !== false ? 'on' : '') + '" data-blk-vis="' + i + '" role="switch" aria-label="공개"></button>' +
          '</div></div>';
      }).join('');
      C.util.qsa('[data-blk-title]', box).forEach(function (inp) { inp.addEventListener('input', function () { blist[+inp.getAttribute('data-blk-title')].title = inp.value; }); });
      C.util.qsa('[data-blk-board]', box).forEach(function (sel) {
        sel.addEventListener('change', function () {
          var i = +sel.getAttribute('data-blk-board');
          blist[i].config = Object.assign({}, blist[i].config || {}, { board_id: sel.value });
        });
      });
      C.util.qsa('[data-blk-cfg]', box).forEach(function (inp) {
        inp.addEventListener('input', function () {
          var i = +inp.getAttribute('data-blk-cfg');
          var k = inp.getAttribute('data-key');
          blist[i].config = Object.assign({}, blist[i].config || {}, {});
          blist[i].config[k] = inp.value;
        });
      });
      C.util.qsa('[data-blk-vis]', box).forEach(function (sw) {
        sw.addEventListener('click', function () {
          var i = +sw.getAttribute('data-blk-vis');
          blist[i].is_visible = !(blist[i].is_visible !== false);
          sw.classList.toggle('on', blist[i].is_visible);
        });
      });
      C.util.qsa('[data-blk-up]', box).forEach(function (btn) {
        btn.addEventListener('click', function () {
          var i = +btn.getAttribute('data-blk-up');
          if (i > 0) { var tmp = blist[i]; blist[i] = blist[i - 1]; blist[i - 1] = tmp; drawBlocks(); }
        });
      });
      C.util.qsa('[data-blk-down]', box).forEach(function (btn) {
        btn.addEventListener('click', function () {
          var i = +btn.getAttribute('data-blk-down');
          if (i < blist.length - 1) { var tmp = blist[i]; blist[i] = blist[i + 1]; blist[i + 1] = tmp; drawBlocks(); }
        });
      });
    }
    drawBlocks();

    // 미리보기 썸네일
    var logoIn = C.util.qs('#stLogo', root), bannerIn = C.util.qs('#stBanner', root);
    logoIn.addEventListener('input', function () {
      C.util.qs('#stLogoPrev', root).innerHTML = logoIn.value ? '<img src="' + esc(logoIn.value) + '" alt="">' : '로고 미리보기';
    });
    bannerIn.addEventListener('input', function () {
      C.util.qs('#stBannerPrev', root).innerHTML = bannerIn.value ? '<img src="' + esc(bannerIn.value) + '" alt="">' : '배너 미리보기';
    });

    var noticeOn = s.show_notice !== false;
    C.util.qs('#stNotice', root).addEventListener('click', function () {
      noticeOn = !noticeOn; this.classList.toggle('on', noticeOn);
    });

    C.util.qs('#stSave', root).addEventListener('click', async function () {
      var btn = this; btn.disabled = true; btn.textContent = '저장 중…';
      try {
        await C.db.upsert('cms_site_settings', {
          id: 'main',
          site_title: C.util.qs('#stTitle', root).value.trim() || '통영시볼링협회',
          site_subtitle: C.util.qs('#stSub', root).value.trim(),
          logo_url: logoIn.value.trim(),
          banner_url: bannerIn.value.trim(),
          show_notice: noticeOn,
          shortcuts: (site().shortcuts || []),
          updated_at: new Date().toISOString()
        }, 'id');
        await C.audit('site_change', 'cms_site_settings', 'main', { action: 'update' });
        await C.layout.load();
        C.app.refreshLayout();
        C.toast('사이트 정보를 저장했어요');
      } catch (e) { C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요')); }
      btn.disabled = false; btn.textContent = '사이트 정보 저장';
    });

    C.util.qs('#scSave', root).addEventListener('click', async function () {
      var btn = this; btn.disabled = true; btn.textContent = '저장 중…';
      try {
        var cur = C.util.clone(site());
        cur.shortcuts = shortcuts.filter(function (x) { return (x.label || '').trim(); });
        cur.updated_at = new Date().toISOString();
        await C.db.upsert('cms_site_settings', cur, 'id');
        await C.audit('site_change', 'cms_site_settings', 'main', { action: 'update_shortcuts', count: cur.shortcuts.length });
        await C.layout.load();
        C.app.refreshLayout();
        C.toast('바로가기를 저장했어요');
      } catch (e) { C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요')); }
      btn.disabled = false; btn.textContent = '바로가기 저장';
    });

    C.util.qs('#blkSave', root).addEventListener('click', async function () {
      var btn = this; btn.disabled = true; btn.textContent = '저장 중…';
      try {
        for (var i = 0; i < blist.length; i++) {
          var b = blist[i];
          await C.db.update('cms_home_blocks', b.id, {
            title: b.title || '',
            sort_order: i + 1,
            is_visible: b.is_visible !== false,
            config: b.config || {}
          });
        }
        await C.audit('site_change', 'cms_home_blocks', 'main', { action: 'update_blocks' });
        await C.layout.load();
        C.app.refreshLayout();
        C.toast('메인 블록을 저장했어요');
      } catch (e) { C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요')); }
      btn.disabled = false; btn.textContent = '블록 설정 저장';
    });

    if (C.state.mode === 'live' && !(C.state.blocks || []).length) {
      var tip = C.util.el('<div class="card" style="margin-top:12px"><div style="font-weight:800;font-size:15px">CMS 초기 데이터가 없습니다</div>' +
        '<p style="font-size:13px;color:var(--sub);margin-top:6px">기본 메뉴·게시판·홈 블록을 DB에 한 번에 만들 수 있어요. 기존 테이블은 건드리지 않습니다.</p>' +
        '<button class="btn primary small" id="seedCms" style="margin-top:10px">기본 데이터 생성</button></div>');
      root.appendChild(tip);
      C.util.qs('#seedCms', tip).addEventListener('click', async function () {
        if (!(await C.confirm({ title: '기본 데이터 생성', message: 'cms_* 테이블에 기본 메뉴·게시판·홈 블록·대회를 만듭니다. 계속할까요?', confirmText: '생성' }))) return;
        try {
          var res = await C.seedInitialData();
          C.toast('기본 데이터를 만들었어요 (메뉴 ' + res.menus + ' · 게시판 ' + res.boards + ')');
          C.app.refresh();
        } catch (e) { C.toast('생성 실패: ' + (e.message || '권한을 확인해 주세요')); }
      });
    }
  }

  /* ---------------- 공개: 대회 ---------------- */
  function renderTournaments(root, _idParam, params) {
    params = params || {};
    var list = (C.state.tournaments || []).slice().sort(function (a, b) { return String(b.event_date || '').localeCompare(String(a.event_date || '')); });
    var focusId = params && params.t;
    root.innerHTML = '<div class="page-title">🏆 대회</div>' +
      '<p class="page-sub">협회 대회 일정과 접수 상태를 확인하세요.</p>' +
      '<div class="card" style="margin-bottom:12px"><div style="font-size:16px;font-weight:800">🎳 상주대회</div>' +
      '<div style="font-size:13px;color:var(--sub);margin-top:5px;font-weight:600">2027 1분기 준비중 · 2026 4분기 기록 보관</div>' +
      '<button class="btn primary small" style="margin-top:12px" data-link="#/sangju">상주대회 열기</button></div>' +
      (list.length ? list.map(function (t) {
        var st = STATUS[t.status] || STATUS.open;
        return '<div class="card" style="margin-bottom:12px;' + (String(t.id) === String(focusId) ? 'outline:2px solid var(--blue);' : '') + '">' +
          '<div style="display:flex;align-items:flex-start;gap:10px">' +
          '<div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:800;letter-spacing:-.02em">' + esc(t.title) + '</div>' +
          '<div style="font-size:13px;color:var(--sub);margin-top:6px;font-weight:600">' + esc(t.event_date || '일정 미정') + (t.venue ? ' · ' + esc(t.venue) : '') + '</div>' +
          (t.season ? '<div class="ms" style="margin-top:4px"><span class="role-chip">' + esc(t.season) + '</span></div>' : '') + '</div>' +
          '<span class="badge ' + st.cls + '">' + st.label + '</span></div>' +
          (t.config_ref && /^https:\/\//.test(t.config_ref) ? '<div class="btn-row" style="margin-top:14px">' +
            '<a class="btn primary small" href="' + esc(t.config_ref) + '" target="_blank" rel="noopener">대회 운영 화면 ↗</a>' +
            '</div>' : '<div class="note gray" style="margin:14px 0 0">아직 운영 화면이 연결되지 않았습니다.</div>') +
          '</div>';
      }).join('') : '<div class="empty"><div class="e-ico">🏆</div><div class="e-t">등록된 대회가 없습니다</div><div class="e-s">관리자가 대회를 만들면 여기에 표시됩니다.</div>' +
        (C.perms.can('tournament_manage') ? '<button class="btn primary small" style="margin-top:14px" data-link="#/admin/tournaments">대회 만들기</button>' : '') + '</div>');
    C.util.qsa('[data-link]', root).forEach(function (b) {
      b.addEventListener('click', function () { C.app.go(b.getAttribute('data-link')); });
    });
  }

  /* ---------------- 관리자: 대회 관리 ---------------- */
  function renderAdminTournaments(root) {
    var list = (C.state.tournaments || []).slice().sort(function (a, b) { return String(b.event_date || '').localeCompare(String(a.event_date || '')); });
    root.innerHTML = '<div class="admin-head"><h2>대회 관리</h2>' +
      '<button class="btn primary small" id="tourAdd">+ 대회 만들기</button>' +
      '<p class="desc">대회 정보를 만들고 기존 대회 운영 모듈(명단·순위·PDF)과 연결합니다. 회원 계정과 대회 데이터는 분리되어 있어요.</p></div>' +
      '<div class="note">대회별 접수·명단·점수는 운영 화면에서 처리하고, 이 화면은 대회 목록과 연결 주소를 관리합니다.</div>' +
      '<div id="tourList" class="admin-grid"></div>';
    C.util.qs('#tourAdd', root).addEventListener('click', function () { openTournamentSheet(null); });
    var box = C.util.qs('#tourList', root);
    if (!list.length) {
      box.innerHTML = '<div class="empty"><div class="e-ico">🏆</div><div class="e-t">대회가 없습니다</div><div class="e-s">대회 만들기로 첫 대회를 등록하세요.</div></div>';
      return;
    }
    box.innerHTML = list.map(function (t) {
      var st = STATUS[t.status] || STATUS.open;
      return '<div class="card"><div style="display:flex;align-items:flex-start;gap:10px">' +
        '<div style="flex:1;min-width:0"><div style="font-size:16px;font-weight:800">' + esc(t.title) + '</div>' +
        '<div style="font-size:12.5px;color:var(--sub);margin-top:5px;font-weight:600">' + esc(t.event_date || '일정 미정') + ' · ' + esc(t.venue || '장소 미정') + '</div>' +
        '<div style="font-size:12px;color:var(--faint);margin-top:3px;font-weight:600">' + esc(t.season || '') + '</div></div>' +
        '<span class="badge ' + st.cls + '">' + st.label + '</span></div>' +
        '<div class="btn-row" style="margin-top:12px">' +
        (t.config_ref && /^https:\/\//.test(t.config_ref) ? '<a class="btn outline small" href="' + esc(t.config_ref) + '" target="_blank" rel="noopener">운영 화면 ↗</a>' : '') +
        '<button class="btn outline small" data-tour-edit="' + esc(t.id) + '">설정</button>' +
        '</div></div>';
    }).join('');
    C.util.qsa('[data-tour-edit]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var t = list.filter(function (x) { return String(x.id) === String(b.getAttribute('data-tour-edit')); })[0];
        openTournamentSheet(t);
      });
    });
  }

  function openTournamentSheet(t) {
    var editing = !!t;
    var item = t ? C.util.clone(t) : { title: '', season: String(new Date().getFullYear()), event_date: '', venue: '', status: 'draft', config_ref: '' };
    var body = '<div class="field"><label for="trTitle">대회 이름</label><input class="input" id="trTitle" value="' + esc(item.title) + '" placeholder="예: 2027 신년 볼링대회"></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="trSeason">시즌/연도</label><input class="input" id="trSeason" value="' + esc(item.season) + '" placeholder="2027"></div>' +
      '<div class="field"><label for="trStatus">상태</label><select class="input" id="trStatus">' +
      Object.keys(STATUS).map(function (k) { return '<option value="' + k + '"' + (item.status === k ? ' selected' : '') + '>' + STATUS[k].label + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="trDate">일시</label><input class="input" id="trDate" value="' + esc(item.event_date) + '" placeholder="2027-01-10 09:30"></div>' +
      '<div class="field"><label for="trVenue">장소</label><input class="input" id="trVenue" value="' + esc(item.venue) + '" placeholder="진우볼링장"></div>' +
      '</div>' +
      '<div class="field"><label for="trRef">대회 운영 화면 주소</label><input class="input" id="trRef" value="' + esc(item.config_ref) + '" placeholder="https://...">' +
      '<p class="hint">기존 대회 앱(진우볼링 상주대회) 주소를 넣으면 참가자가 명단·순위로 바로 이동합니다. 비워 두면 준비중으로 표시됩니다.</p></div>';
    var root = C.sheet({
      title: editing ? '대회 설정' : '대회 만들기',
      body: body,
      footer: (editing ? '<button class="btn danger" id="trDel">삭제</button>' : '') + '<button class="btn primary" id="trSave">' + (editing ? '저장' : '만들기') + '</button>',
      onMount: function (bodyEl) {
        C.util.qs('#trSave', root).addEventListener('click', async function () {
          var title = C.util.qs('#trTitle', bodyEl).value.trim();
          if (!title) { C.toast('대회 이름을 입력해 주세요'); return; }
          var ref = C.util.qs('#trRef', bodyEl).value.trim();
          if (ref && !/^https:\/\//.test(ref)) { C.toast('운영 화면 주소는 https:// 로 시작해야 합니다'); return; }
          var saveBtn = this; saveBtn.disabled = true;
          var payload = {
            title: title,
            season: C.util.qs('#trSeason', bodyEl).value.trim(),
            event_date: C.util.qs('#trDate', bodyEl).value.trim(),
            venue: C.util.qs('#trVenue', bodyEl).value.trim(),
            status: C.util.qs('#trStatus', bodyEl).value,
            config_ref: ref
          };
          try {
            if (editing) await C.db.update('cms_tournaments', item.id, payload);
            else await C.db.insert('cms_tournaments', payload);
            await C.audit('tournament_change', 'cms_tournaments', editing ? item.id : title, { action: editing ? 'update' : 'create', title: title });
            await C.layout.load();
            C.closeSheet();
            C.app.refresh();
            C.toast(editing ? '대회를 저장했어요' : '대회를 만들었어요');
          } catch (e) { saveBtn.disabled = false; C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요')); }
        });
        if (editing) {
          C.util.qs('#trDel', root).addEventListener('click', async function () {
            var ok = await C.confirm({ title: '대회 삭제', message: '「' + item.title + '」 대회를 목록에서 삭제할까요? 운영 화면의 명단·점수는 삭제되지 않습니다.', confirmText: '삭제', danger: true });
            if (!ok) return;
            try {
              await C.db.remove('cms_tournaments', item.id);
              await C.audit('tournament_change', 'cms_tournaments', item.id, { action: 'delete' });
              await C.layout.load();
              C.closeSheet();
              C.app.refresh();
              C.toast('대회를 삭제했어요');
            } catch (e) { C.toast('삭제 실패: ' + e.message); }
          });
        }
      }
    });
  }

  /* ---------------- 관리자: 활동 로그 ---------------- */
  async function renderAdminAudit(root) {
    root.innerHTML = '<div class="admin-head"><h2>관리자 활동 로그</h2>' +
      '<button class="btn outline small" id="logExport">⬇ 전체 백업(JSON)</button>' +
      '<p class="desc">누가 언제 무엇을 바꿨는지 기록합니다. 로그인·메뉴·게시글·권한·대회·점수·백업 작업이 남습니다.</p></div>' +
      '<div class="toolbar">' +
      '<select class="input" id="logAction" style="max-width:180px"><option value="">전체 작업</option>' +
      Object.keys(ACTION_LABELS).map(function (k) { return '<option value="' + k + '">' + ACTION_LABELS[k] + '</option>'; }).join('') + '</select>' +
      '<input class="input" id="logSearch" placeholder="이름·대상 검색" style="flex:1;min-width:150px">' +
      '</div>' +
      '<div id="logList"></div>' +
      '<div style="height:10px"></div>' +
      (C.state.mode === 'preview' ? '<button class="btn outline block" id="resetPreview">미리보기 데이터 초기화</button>' : '');

    var logs = [];
    async function load() {
      try { logs = await C.db.select('cms_audit_logs', { order: { col: 'created_at', asc: false }, limit: 300 }); }
      catch (e) { logs = []; }
      try {
        var local = logs.filter(function (l) { return String(l.id) === 'local'; });
      } catch (e) { }
      draw();
    }
    function draw() {
      var box = C.util.qs('#logList', root);
      var act = C.util.qs('#logAction', root).value;
      var q = C.util.qs('#logSearch', root).value.trim().toLowerCase();
      var rows = logs.filter(function (l) {
        if (act && l.action !== act) return false;
        if (q) {
          var s = ((l.actor_name || '') + ' ' + (l.target_type || '') + ' ' + (l.target_id || '') + ' ' + JSON.stringify(l.detail || {})).toLowerCase();
          if (s.indexOf(q) === -1) return false;
        }
        return true;
      });
      if (!rows.length) {
        box.innerHTML = '<div class="empty"><div class="e-ico">📜</div><div class="e-t">기록이 없습니다</div><div class="e-s">관리 작업을 하면 여기에 쌓입니다.</div></div>';
        return;
      }
      box.innerHTML = '<div class="card tight" style="padding:4px 16px">' + rows.map(function (l) {
        var d = l.detail || {};
        var summary = d.note || d.title || D_target(l) || '';
        return '<div class="menu-row" style="align-items:flex-start">' +
          '<span class="mico" style="font-size:15px">' + (l.action === 'login' ? '🔑' : l.action === 'perm_change' ? '🛡' : l.action === 'post_change' ? '📝' : l.action === 'menu_change' ? '🧭' : l.action === 'tournament_change' ? '🏆' : l.action === 'site_change' ? '🎨' : '📦') + '</span>' +
          '<div class="mgrow"><div class="mt">' + esc(ACTION_LABELS[l.action] || l.action) +
          ' <span class="tag">' + esc(l.target_type || '-') + '</span></div>' +
          '<div class="ms"><span>' + esc(l.actor_name || '시스템') + '</span><span>·</span><span>' + C.util.fmtFull(l.created_at) + '</span></div>' +
          (summary ? '<div style="font-size:12px;color:var(--sub);margin-top:4px;font-weight:600">' + esc(String(summary).slice(0, 90)) + '</div>' : '') +
          '<details style="margin-top:4px"><summary style="font-size:11px;color:var(--faint);cursor:pointer">상세</summary>' +
          '<pre style="font-size:11px;white-space:pre-wrap;color:var(--sub);background:#f8f9fb;border-radius:8px;padding:8px;margin:6px 0 0;max-height:160px;overflow:auto">' + esc(JSON.stringify(d, null, 1)) + '</pre></details>' +
          '</div></div>';
      }).join('') + '</div>';
    }
    function D_target(l) { return (l.target_id && String(l.target_id).slice(0, 8)) || ''; }

    C.util.qs('#logAction', root).addEventListener('change', draw);
    var timer = null;
    C.util.qs('#logSearch', root).addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(draw, 180); });

    C.util.qs('#logExport', root).addEventListener('click', async function () {
      var btn = this; btn.disabled = true; btn.textContent = '내려받는 중…';
      try {
        var data = await C.exportAll();
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'tongyeong-cms-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
        await C.audit('backup_restore', 'cms', 'export', { note: 'CMS 데이터 내려받기' });
        C.toast('백업 파일을 내려받았어요');
      } catch (e) { C.toast('내보내기 실패: ' + e.message); }
      btn.disabled = false; btn.textContent = '⬇ 전체 백업(JSON)';
    });

    var rp = C.util.qs('#resetPreview', root);
    if (rp) rp.addEventListener('click', async function () {
      var ok = await C.confirm({ title: '미리보기 초기화', message: '이 브라우저에 저장된 미리보기 데이터를 처음 상태로 되돌립니다. 실제 Supabase 데이터는 건드리지 않습니다.', confirmText: '초기화', danger: true });
      if (!ok) return;
      C.resetPreview();
      await C.layout.load();
      C.app.refresh();
      C.toast('미리보기 데이터를 초기화했어요');
    });

    load();
  }

  C.home = { blocks: blocks, nextTournament: nextTournament, status: STATUS };
  C.views = C.views || {};
  C.views.home = renderHome;
  C.views.tournament = renderTournaments;
  C.views.adminSite = renderAdminSite;
  C.views.adminTournaments = renderAdminTournaments;
  C.views.adminAudit = renderAdminAudit;
})();
