/* =========================================================================
 * 통합 게시판 · 게시글 (js/cms-boards.js)
 * - 게시판 생성/수정: 일반·공지·사진·자료실, 분류, 읽기/쓰기 권한, 댓글/첨부
 * - 게시글: 작성·수정·삭제, 상단 고정, 숨김, 검색·분류 필터, 첨부(Storage cms-files)
 * - 댓글 목록/작성/삭제
 * - 파일 업로드는 Storage 버킷이 없으면 미리보기 메타데이터로 남겨 화면이 끊기지 않게 함
 * ========================================================================= */
(function () {
  'use strict';
  var C = window.CMS;
  var TYPE_META = {
    general: { label: '일반 게시판', icon: '💬', tag: '' },
    notice: { label: '공지사항', icon: '📢', tag: 'amber' },
    gallery: { label: '사진 게시판', icon: '📸', tag: 'blue' },
    archive: { label: '자료실', icon: '📁', tag: 'green' }
  };
  function typeMeta(t) { return TYPE_META[t] || TYPE_META.general; }
  function boardById(id) {
    return (C.state.boards || []).filter(function (b) { return String(b.id) === String(id); })[0] || null;
  }
  function isAdminish() { return C.perms.can('site_edit') || C.perms.can('post_edit') || C.perms.can('member_manage'); }
  function roleAllowed(list) {
    list = list || [];
    if (!list.length) return true;
    if (C.perms.can('site_edit')) return true;
    if (list.indexOf(C.state.roleKey) > -1) return true;
    var mine = C.perms.role(C.state.roleKey);
    var myRank = mine ? mine.rank_order : 99;
    return list.some(function (k) { var r = C.perms.role(k); return r && r.rank_order >= myRank; });
  }
  function canRead(board) {
    if (!board) return false;
    var only = board.allowed_user_ids || [];
    if (C.perms.can('site_edit') || C.perms.can('member_manage')) return true;
    if (only.length) return !!(C.state.user && only.indexOf(C.state.user.id) > -1);
    if ((board.read_roles || []).length) return C.auth.isLoggedIn() && roleAllowed(board.read_roles);
    if (board.is_public) return true;
    return C.auth.isLoggedIn();
  }
  function canWrite(board) {
    if (!board) return false;
    if (!C.perms.can('post_write')) return false;
    if (C.perms.can('site_edit')) return true;
    if (!roleAllowed(board.write_roles)) return false;
    var only = board.allowed_user_ids || [];
    if (only.length) return C.state.user && only.indexOf(C.state.user.id) > -1;
    return true;
  }
  function canEdit(post) {
    if (!post) return false;
    if (C.perms.can('post_edit')) return true;
    return !!(C.state.user && post.author_id && String(post.author_id) === String(C.state.user.id));
  }
  function canDelete(post) {
    if (!post) return false;
    if (C.perms.can('post_delete')) return true;
    return !!(C.state.user && post.author_id && String(post.author_id) === String(C.state.user.id));
  }

  async function loadPosts(boardId, opts) {
    opts = opts || {};
    var q = { eq: { board_id: boardId }, order: { col: 'created_at', asc: false } };
    var rows = [];
    try { rows = await C.db.select('cms_posts', q); }
    catch (e) { C.toast('게시글을 불러오지 못했어요'); return []; }
    rows = rows.filter(function (p) {
      if (p.is_hidden && !isAdminish()) return false;
      if (opts.category && p.category !== opts.category) return false;
      if (opts.search) {
        var s = (p.title + ' ' + (p.content || '')).toLowerCase();
        if (s.indexOf(opts.search.toLowerCase()) === -1) return false;
      }
      return true;
    });
    rows.sort(function (a, b) {
      if (!!a.is_pinned !== !!b.is_pinned) return a.is_pinned ? -1 : 1;
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
    return rows;
  }
  async function loadComments(postId) {
    try {
      return await C.db.select('cms_comments', { eq: { post_id: postId }, order: { col: 'created_at', asc: true } });
    } catch (e) { return []; }
  }
  async function countComments(postId) {
    try { var rows = await C.db.select('cms_comments', { eq: { post_id: postId } }); return rows.length; }
    catch (e) { return 0; }
  }

  /* ---------------- 공개: 게시판 ---------------- */
  function renderBoard(root, boardId) {
    var board = boardById(boardId);
    if (!board) {
      root.innerHTML = '<div class="empty"><div class="e-ico">🔍</div><div class="e-t">게시판을 찾을 수 없습니다</div><div class="e-s">삭제되었거나 주소가 바뀌었을 수 있어요.</div><button class="btn outline small" style="margin-top:14px" onclick="location.hash=\'#/home\'">홈으로</button></div>';
      return;
    }
    if (!canRead(board)) {
      root.innerHTML = '<div class="empty"><div class="e-ico">🔒</div><div class="e-t">접근 권한이 없습니다</div><div class="e-s">이 게시판은 ' + (C.state.user ? '지정된 등급' : '로그인한 회원') + '만 볼 수 있어요.</div>' +
        (C.state.user ? '' : '<button class="btn primary small" style="margin-top:14px" id="boardLogin">로그인</button>') + '</div>';
      var lb = C.util.qs('#boardLogin', root); if (lb) lb.addEventListener('click', function () { C.app.openLogin(); });
      return;
    }

    var meta = typeMeta(board.board_type);
    root.innerHTML =
      '<div class="page-title">' + meta.icon + ' ' + C.util.esc(board.title) + '</div>' +
      '<p class="page-sub">' + C.util.esc(board.description || '') + '</p>' +
      '<div class="toolbar">' +
      '<input class="input" id="bdSearch" placeholder="제목·내용 검색" aria-label="게시글 검색" style="flex:1;min-width:160px">' +
      (C.perms.can('site_edit') ? '<button class="btn outline small" id="bdSettings">⚙️ 설정</button>' : '') +
      (canWrite(board) ? '<button class="btn primary small" id="bdWrite">✏️ 글쓰기</button>' : '') +
      '</div>' +
      '<div class="chips scroll" id="bdCats"></div>' +
      '<div id="bdList"></div>';

    var state = { cat: '', q: '' };
    var cats = ['전체'].concat(board.categories || []);
    var catBox = C.util.qs('#bdCats', root);
    cats.forEach(function (c) {
      var b = C.util.el('<button type="button" class="' + (c === '전체' ? 'on' : '') + '">' + C.util.esc(c) + '</button>');
      b.addEventListener('click', function () {
        state.cat = c === '전체' ? '' : c;
        C.util.qsa('button', catBox).forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on'); draw();
      });
      catBox.appendChild(b);
    });

    var timer = null;
    C.util.qs('#bdSearch', root).addEventListener('input', function (e) {
      clearTimeout(timer);
      var v = e.target.value.trim();
      timer = setTimeout(function () { state.q = v; draw(); }, 220);
    });
    var wb = C.util.qs('#bdWrite', root); if (wb) wb.addEventListener('click', function () { openPostSheet(board, null); });
    var sb = C.util.qs('#bdSettings', root); if (sb) sb.addEventListener('click', function () { openBoardSheet(board); });

    async function draw() {
      var listBox = C.util.qs('#bdList', root);
      listBox.innerHTML = '<div class="empty" style="background:#fff"><div class="e-s">게시글을 불러오는 중…</div></div>';
      var posts = await loadPosts(board.id, { category: state.cat, search: state.q });
      if (!posts.length) {
        listBox.innerHTML = '<div class="empty"><div class="e-ico">' + meta.icon + '</div><div class="e-t">아직 게시글이 없습니다</div><div class="e-s">' +
          (canWrite(board) ? '글쓰기 버튼으로 첫 글을 남겨 보세요.' : '관리자가 글을 올리면 여기에 표시됩니다.') + '</div></div>';
        return;
      }
      var countMap = {};
      try {
        var cmts = await C.db.select('cms_comments', { in: { post_id: posts.map(function (p) { return p.id; }) } });
        cmts.forEach(function (c) { countMap[c.post_id] = (countMap[c.post_id] || 0) + 1; });
      } catch (e) { }

      if (board.board_type === 'gallery') {
        listBox.innerHTML = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' + posts.map(function (p) {
          var att = (p.attachments || [])[0];
          var img = att && att.url && /^https:\/\//.test(att.url) ? '<img loading="lazy" decoding="async" src="' + C.util.esc(att.url) + '" alt="">' : '<span style="font-size:30px">' + meta.icon + '</span>';
          return '<button type="button" class="card" data-post="' + C.util.esc(p.id) + '" style="padding:10px;text-align:left">' +
            '<span class="thumb" style="height:110px;margin:0">' + img + '</span>' +
            '<span style="display:block;font-size:14px;font-weight:800;margin-top:9px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
            (p.is_pinned ? '📌 ' : '') + C.util.esc(p.title) + '</span>' +
            '<span style="display:block;font-size:11.5px;color:var(--faint);margin-top:3px">' + C.util.relTime(p.created_at) + '</span></button>';
        }).join('') + '</div>';
      } else {
        listBox.innerHTML = '<div class="card list-card">' + posts.map(function (p) {
          return '<button type="button" class="list-row" data-post="' + C.util.esc(p.id) + '">' +
            (p.category ? '<span class="badge ' + (board.board_type === 'notice' ? 'amber' : 'gray') + '">' + C.util.esc(p.category) + '</span>' : '') +
            '<span class="grow"><span class="t">' + (p.is_pinned ? '📌 ' : '') + C.util.esc(p.title) + (p.is_hidden ? ' <span class="tag red">숨김</span>' : '') + '</span>' +
            '<span class="s">' + C.util.esc(p.author_name || '협회') + ' · ' + C.util.relTime(p.created_at) +
            ((countMap[p.id] || 0) > 0 ? ' · 💬 ' + countMap[p.id] : '') + '</span></span>' +
            '<span class="chev">›</span></button>';
        }).join('') + '</div>';
      }
      C.util.qsa('[data-post]', listBox).forEach(function (b) {
        b.addEventListener('click', function () { location.hash = '#/post/' + b.getAttribute('data-post'); });
      });
    }
    draw();
  }

  /* ---------------- 공개: 게시글 상세 ---------------- */
  async function renderPost(root, postId) {
    root.innerHTML = '<div class="empty"><div class="e-s">불러오는 중…</div></div>';
    var post = null;
    try { var rows = await C.db.select('cms_posts', { eq: { id: postId }, limit: 1 }); post = rows[0]; }
    catch (e) { }
    if (!post) {
      root.innerHTML = '<div class="empty"><div class="e-ico">📄</div><div class="e-t">게시글을 찾을 수 없습니다</div><div class="e-s">삭제되었거나 주소가 바뀌었을 수 있어요.</div><button class="btn outline small" style="margin-top:14px" onclick="history.back()">돌아가기</button></div>';
      return;
    }
    var board = boardById(post.board_id);
    if (board && !canRead(board)) {
      root.innerHTML = '<div class="empty"><div class="e-ico">🔒</div><div class="e-t">접근 권한이 없습니다</div><div class="e-s">이 게시글은 지정된 회원만 볼 수 있어요.</div></div>';
      return;
    }
    var comments = board && board.allow_comment === false ? [] : await loadComments(post.id);
    var atts = post.attachments || [];

    root.innerHTML =
      '<button type="button" class="text-btn" id="postBack" style="margin-bottom:12px">← ' + C.util.esc(board ? board.title : '게시판') + '</button>' +
      '<article class="card">' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      (post.category ? '<span class="badge amber">' + C.util.esc(post.category) + '</span>' : '') +
      (post.is_pinned ? '<span class="tag blue">📌 상단 고정</span>' : '') +
      (post.is_hidden ? '<span class="tag red">숨김</span>' : '') + '</div>' +
      '<h2 style="font-size:20px;font-weight:800;letter-spacing:-.02em;margin:10px 0 6px;line-height:1.35">' + C.util.esc(post.title) + '</h2>' +
      '<div style="font-size:12.5px;color:var(--faint);font-weight:600">' + C.util.esc(post.author_name || '협회') + ' · ' + C.util.fmtFull(post.created_at) + '</div>' +
      '<div style="margin-top:16px;font-size:15px;line-height:1.75;white-space:pre-wrap;word-break:break-word">' + C.util.esc(post.content || '') + '</div>' +
      (atts.length ? '<div style="margin-top:18px;border-top:1px solid var(--line);padding-top:14px">' + atts.map(function (a) {
        var label = '📎 ' + C.util.esc(a.name || '첨부파일') + (a.size ? ' <span style="color:var(--faint);font-weight:500">(' + Math.round(a.size / 1024) + 'KB)</span>' : '');
        return a.url && /^https:\/\//.test(a.url)
          ? '<a href="' + C.util.esc(a.url) + '" target="_blank" rel="noopener" style="display:flex;gap:8px;align-items:center;font-size:13.5px;font-weight:700;color:var(--blue);padding:7px 0">' + label + '</a>'
          : '<div style="display:flex;gap:8px;align-items:center;font-size:13.5px;font-weight:700;color:var(--sub);padding:7px 0">' + label + ' <span class="tag">미리보기 · 업로드 안 됨</span></div>';
      }).join('') : '') + '</div>' +
      ((canEdit(post) || canDelete(post)) ? '<div style="display:flex;gap:8px;margin-top:18px;flex-wrap:wrap">' +
        (canEdit(post) ? '<button class="btn outline small" id="postEdit">수정</button>' : '') +
        (C.perms.can('post_edit') || C.perms.can('site_edit') ? '<button class="btn outline small" id="postPin">' + (post.is_pinned ? '고정 해제' : '상단 고정') + '</button>' : '') +
        (C.perms.can('post_edit') || C.perms.can('site_edit') ? '<button class="btn outline small" id="postHide">' + (post.is_hidden ? '숨김 해제' : '숨김') + '</button>' : '') +
        (canDelete(post) ? '<button class="btn danger small" id="postDel">삭제</button>' : '') +
        '</div>' : '') +
      '</article>' +
      (board && board.allow_comment !== false ? commentBlock(post, board, comments) : '');

    var back = C.util.qs('#postBack', root);
    back.addEventListener('click', function () { location.hash = board ? '#/board/' + board.id : '#/home'; });
    var pe = C.util.qs('#postEdit', root); if (pe) pe.addEventListener('click', function () { openPostSheet(board, post); });
    var pp = C.util.qs('#postPin', root); if (pp) pp.addEventListener('click', async function () {
      try { await C.db.update('cms_posts', post.id, { is_pinned: !post.is_pinned }); await C.audit('post_change', 'cms_posts', post.id, { action: 'pin', value: !post.is_pinned }); renderPost(root, post.id); }
      catch (e) { C.toast('변경 실패: ' + e.message); }
    });
    var ph = C.util.qs('#postHide', root); if (ph) ph.addEventListener('click', async function () {
      try { await C.db.update('cms_posts', post.id, { is_hidden: !post.is_hidden }); await C.audit('post_change', 'cms_posts', post.id, { action: 'hide', value: !post.is_hidden }); renderPost(root, post.id); }
      catch (e) { C.toast('변경 실패: ' + e.message); }
    });
    var pd = C.util.qs('#postDel', root); if (pd) pd.addEventListener('click', async function () {
      var ok = await C.confirm({ title: '게시글 삭제', message: '「' + post.title + '」 글을 삭제할까요? 댓글도 함께 삭제됩니다.', confirmText: '삭제', danger: true });
      if (!ok) return;
      try {
        var list = await loadComments(post.id);
        for (var i = 0; i < list.length; i++) await C.db.remove('cms_comments', list[i].id);
        await C.db.remove('cms_posts', post.id);
        await C.audit('post_change', 'cms_posts', post.id, { action: 'delete', title: post.title });
        C.toast('삭제했어요');
        location.hash = board ? '#/board/' + board.id : '#/home';
      } catch (e) { C.toast('삭제 실패: ' + e.message); }
    });
    bindCommentBlock(root, post);
  }

  function commentBlock(post, board, comments) {
    return '<div class="section-head"><h2>댓글 <span style="color:var(--faint);font-weight:700;font-size:14px">' + comments.length + '</span></h2></div>' +
      '<div class="card list-card" id="cmtList" style="padding:6px 18px">' +
      (comments.length ? comments.map(function (c) {
        return '<div class="list-row" style="align-items:flex-start">' +
          '<span class="grow"><span class="t" style="font-size:13.5px">' + C.util.esc(c.author_name || '회원') + '</span>' +
          '<span class="s" style="color:var(--ink);font-size:14px;font-weight:500;white-space:pre-wrap;margin-top:5px">' + C.util.esc(c.content) + '</span>' +
          '<span class="s" style="color:var(--faint)">' + C.util.relTime(c.created_at) + '</span></span>' +
          ((C.perms.can('post_delete') || (C.state.user && String(c.author_id) === String(C.state.user.id))) ? '<button class="text-btn danger" data-cmt="' + C.util.esc(c.id) + '">삭제</button>' : '') +
          '</div>';
      }).join('') : '<div class="empty" style="background:transparent;padding:20px 0"><div class="e-s">첫 댓글을 남겨 보세요.</div></div>') +
      '</div>' +
      (C.auth.isLoggedIn()
        ? '<div class="card" style="margin-top:12px;padding:12px 14px"><textarea class="input" id="cmtInput" rows="2" placeholder="댓글을 입력하세요" style="min-height:70px"></textarea>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn primary small" id="cmtSend">댓글 등록</button></div></div>'
        : '<button class="btn outline block" style="margin-top:12px" id="cmtLogin">로그인하고 댓글 쓰기</button>');
  }

  function bindCommentBlock(root, post) {
    var login = C.util.qs('#cmtLogin', root);
    if (login) login.addEventListener('click', function () { C.app.openLogin(); });
    var send = C.util.qs('#cmtSend', root);
    var cmtInput = C.util.qs('#cmtInput', root);
    var cmtKey = 'cms-draft-comment-' + post.id;
    if (cmtInput) {
      try { cmtInput.value = localStorage.getItem(cmtKey) || ''; } catch (e) { }
      cmtInput.addEventListener('input', function () {
        try { if (cmtInput.value) localStorage.setItem(cmtKey, cmtInput.value); else localStorage.removeItem(cmtKey); } catch (e) { }
      });
    }
    if (send) send.addEventListener('click', async function () {
      var input = C.util.qs('#cmtInput', root);
      var text = input.value.trim();
      if (!text) { C.toast('댓글 내용을 입력해 주세요'); return; }
      send.disabled = true;
      try {
        await C.db.insert('cms_comments', {
          post_id: post.id,
          author_id: C.state.user && C.state.user.preview ? null : (C.state.user ? C.state.user.id : null),
          author_name: (C.state.profile && C.state.profile.name) || (C.state.user && C.state.user.name) || '회원',
          content: text
        });
        await C.audit('post_change', 'cms_comments', post.id, { action: 'comment' });
        try { localStorage.removeItem(cmtKey); } catch (e) { }
        renderPost(root, post.id);
      } catch (e) { C.toast('댓글 등록 실패: ' + (e.message || '권한을 확인해 주세요')); send.disabled = false; }
    });
    C.util.qsa('[data-cmt]', root).forEach(function (b) {
      b.addEventListener('click', async function () {
        var ok = await C.confirm({ title: '댓글 삭제', message: '이 댓글을 삭제할까요?', confirmText: '삭제', danger: true });
        if (!ok) return;
        try { await C.db.remove('cms_comments', b.getAttribute('data-cmt')); renderPost(root, post.id); }
        catch (e) { C.toast('삭제 실패: ' + e.message); }
      });
    });
  }

  /* ---------------- 글쓰기 / 수정 시트 ---------------- */
  function openPostSheet(board, post) {
    if (!board) { C.toast('게시판을 먼저 선택해 주세요'); return; }
    var editing = !!post;
    var draftKey = 'cms-draft-post-' + board.id;
    var draft = null;
    if (!editing) { try { draft = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch (e) { } }
    var p = post ? C.util.clone(post) : (draft && (draft.title || draft.content)
      ? { title: draft.title || '', content: draft.content || '', category: draft.category || (board.categories || [])[0] || '', attachments: [] }
      : { title: '', content: '', category: (board.categories || [])[0] || '', attachments: [] });
    var atts = p.attachments || [];
    var body =
      (C.state.mode === 'preview' ? '<div class="note amber">미리보기입니다. 등록해도 실제 게시판에 올라가지 않고 이 기기에만 남습니다.</div>' : '') +
      (!editing && draft && (draft.title || draft.content) ? '<div class="note">임시저장한 글을 불러왔습니다. 그대로 이어서 쓰면 됩니다.</div>' : '') +
      (board.categories && board.categories.length ? '<div class="field"><label for="psCat">분류</label><select class="input" id="psCat">' +
        board.categories.map(function (c) { return '<option value="' + C.util.esc(c) + '"' + (c === p.category ? ' selected' : '') + '>' + C.util.esc(c) + '</option>'; }).join('') +
        '</select></div>' : '') +
      '<div class="field"><label for="psTitle">제목</label><input class="input" id="psTitle" maxlength="120" placeholder="제목을 입력하세요" value="' + C.util.esc(p.title) + '"></div>' +
      '<div class="field"><label for="psContent">내용</label><textarea class="input" id="psContent" rows="8" placeholder="내용을 입력하세요">' + C.util.esc(p.content) + '</textarea></div>' +
      (board.allow_attachment !== false
        ? '<div class="field"><span class="label">첨부파일</span><input type="file" class="file" id="psFile" multiple>' +
        '<div id="psAtts" style="margin-top:8px">' + atts.map(function (a, i) {
          return '<div class="mini-row"><span style="flex:1;font-size:13px;font-weight:600">📎 ' + C.util.esc(a.name) + '</span><button type="button" class="text-btn danger" data-rmatt="' + i + '">빼기</button></div>';
        }).join('') + '</div>' +
        '<p class="hint">' + (C.state.mode === 'preview'
          ? '미리보기 모드에서는 실제 업로드 없이 파일 이름만 기록됩니다. SQL 적용 후에는 Storage(cms-files)에 저장됩니다.'
          : 'Storage 버킷 cms-files 에 업로드됩니다.') + '</p></div>'
        : '') +
      (C.perms.can('post_edit') || C.perms.can('site_edit')
        ? '<div class="check-row"><div><div class="ct">상단 고정</div><div class="cs">목록 맨 위에 고정합니다</div></div><button type="button" class="switch ' + (p.is_pinned ? 'on' : '') + '" id="psPin" role="switch"></button></div>' : '');

    var root = C.sheet({
      title: editing ? '게시글 수정' : '글쓰기',
      subtitle: board.title + ' · ' + (typeMeta(board.board_type).label),
      body: body,
      footer: '<button type="button" class="btn primary" id="psSave">' + (editing ? '수정 저장' : '등록') + '</button>',
      onMount: mount
    });
    if (!root) return;

    function mount(bodyEl) {
      if (!editing) {
        var saveDraft = function () {
          try {
            var t = C.util.qs('#psTitle', bodyEl).value, c = C.util.qs('#psContent', bodyEl).value;
            var cat = C.util.qs('#psCat', bodyEl);
            if (t || c) localStorage.setItem(draftKey, JSON.stringify({ title: t, content: c, category: cat ? cat.value : '' }));
            else localStorage.removeItem(draftKey);
          } catch (e) { }
        };
        C.util.qs('#psTitle', bodyEl).addEventListener('input', saveDraft);
        C.util.qs('#psContent', bodyEl).addEventListener('input', saveDraft);
      }
      var attBox = C.util.qs('#psAtts', bodyEl);
      if (attBox) {
        C.util.qsa('[data-rmatt]', attBox).forEach(function (b) {
          b.addEventListener('click', async function () {
            if (!(await C.confirm({ title: '첨부 빼기', message: '이 첨부파일을 뺄까요? 저장하면 되돌릴 수 없습니다.', confirmText: '빼기', danger: true }))) return;
            atts.splice(Number(b.getAttribute('data-rmatt')), 1);
            mountAtts();
          });
        });
      }
      function mountAtts() {
        if (!attBox) return;
        attBox.innerHTML = atts.map(function (a, i) {
          return '<div class="mini-row"><span style="flex:1;font-size:13px;font-weight:600">📎 ' + C.util.esc(a.name) + '</span><button type="button" class="text-btn danger" data-rmatt="' + i + '">빼기</button></div>';
        }).join('');
        C.util.qsa('[data-rmatt]', attBox).forEach(function (b) {
          b.addEventListener('click', async function () {
            if (!(await C.confirm({ title: '첨부 빼기', message: '이 첨부파일을 뺄까요? 저장하면 되돌릴 수 없습니다.', confirmText: '빼기', danger: true }))) return;
            atts.splice(Number(b.getAttribute('data-rmatt')), 1); mountAtts();
          });
        });
      }
      var pin = C.util.qs('#psPin', bodyEl);
      if (pin) pin.addEventListener('click', function () {
        p.is_pinned = !p.is_pinned;
        pin.classList.toggle('on', p.is_pinned);
      });

      C.util.qs('#psSave', root).addEventListener('click', async function () {
        var title = C.util.qs('#psTitle', bodyEl).value.trim();
        var content = C.util.qs('#psContent', bodyEl).value;
        if (!title) { C.toast('제목을 입력해 주세요'); return; }
        var btn = this; btn.disabled = true; btn.textContent = '저장 중…';
        try {
          var fileInput = C.util.qs('#psFile', bodyEl);
          if (fileInput && fileInput.files && fileInput.files.length) {
            for (var i = 0; i < fileInput.files.length; i++) {
              try {
                var up = await C.files.upload(fileInput.files[i], board.id);
                if (up) atts.push(up);
              } catch (ue) {
                atts.push({ name: fileInput.files[i].name, size: fileInput.files[i].size, url: '', preview: true, error: ue.message });
                C.toast('파일은 이름만 저장했어요 (Storage 설정 필요)');
              }
            }
          }
          var catEl = C.util.qs('#psCat', bodyEl);
          var payload = {
            board_id: board.id,
            title: title,
            content: content,
            category: catEl ? catEl.value : '',
            attachments: atts,
            is_pinned: !!p.is_pinned
          };
          if (editing) {
            await C.db.update('cms_posts', p.id, payload);
            await C.audit('post_change', 'cms_posts', p.id, { action: 'update', title: title });
          } else {
            payload.author_id = C.state.user && !C.state.user.preview ? C.state.user.id : null;
            payload.author_name = (C.state.profile && C.state.profile.name) || (C.state.user && C.state.user.name) || '협회';
            var row = await C.db.insert('cms_posts', payload);
            await C.audit('post_change', 'cms_posts', row && row.id, { action: 'create', title: title });
          }
          if (!editing) { try { localStorage.removeItem(draftKey); } catch (e) { } }
          C.closeSheet();
          C.toast(editing ? '게시글을 수정했어요' : (C.state.mode === 'preview' ? '미리보기에만 등록했어요 (실제 게시 안 됨)' : '게시글을 등록했어요'));
          var curView = C.app.route && C.app.route.def.view;
          if (editing && curView === 'post') renderPost(document.getElementById('main'), p.id);
          else if (curView === 'adminPosts') C.app.refresh();
          else if (location.hash === '#/board/' + board.id) C.app.refresh();
          else location.hash = '#/board/' + board.id;
        } catch (e) {
          C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요'));
          btn.disabled = false; btn.textContent = editing ? '수정 저장' : '등록';
        }
      });
    }
  }

  /* ---------------- 게시판 설정 시트 ---------------- */
  function openBoardSheet(board) {
    var editing = !!board;
    var b = board ? C.util.clone(board) : {
      title: '', description: '', board_type: 'general', categories: [], is_public: true,
      allow_comment: true, allow_attachment: true, read_roles: [], write_roles: [], allowed_user_ids: []
    };
    var body =
      '<div class="field"><label for="bsTitle">게시판 이름</label><input class="input" id="bsTitle" maxlength="40" value="' + C.util.esc(b.title) + '" placeholder="예: 자유게시판"></div>' +
      '<div class="field"><label for="bsDesc">설명</label><input class="input" id="bsDesc" maxlength="80" value="' + C.util.esc(b.description) + '" placeholder="게시판 소개 한 줄"></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="bsType">게시판 종류</label><select class="input" id="bsType">' +
      Object.keys(TYPE_META).map(function (k) { return '<option value="' + k + '"' + (b.board_type === k ? ' selected' : '') + '>' + TYPE_META[k].label + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label for="bsCats">분류 (쉼표로 구분)</label><input class="input" id="bsCats" value="' + C.util.esc((b.categories || []).join(', ')) + '" placeholder="공지, 대회"></div>' +
      '</div>' +
      '<div class="field"><span class="label">읽기 허용 등급</span><div class="chips" id="bsReadRoles" style="margin:0">' +
      (C.state.roles || []).map(function (r) { return '<button type="button" class="soft' + ((b.read_roles || []).indexOf(r.key) > -1 ? ' on' : '') + '" data-role="' + r.key + '">' + C.util.esc(r.name) + '</button>'; }).join('') +
      '</div><p class="hint">아무것도 고르지 않으면 공개 게시판처럼 동작합니다.</p></div>' +
      '<div class="field"><span class="label">글쓰기 허용 등급</span><div class="chips" id="bsWriteRoles" style="margin:0">' +
      (C.state.roles || []).map(function (r) { return '<button type="button" class="soft' + ((b.write_roles || []).indexOf(r.key) > -1 ? ' on' : '') + '" data-role="' + r.key + '">' + C.util.esc(r.name) + '</button>'; }).join('') +
      '</div><p class="hint">비워 두면 글쓰기 권한이 있는 모든 회원이 쓸 수 있어요.</p></div>' +
      '<div class="field"><span class="label">특정 회원만 접근 허용</span>' +
      '<div id="bsMembers" style="max-height:190px;overflow:auto;border:1px solid var(--line);border-radius:12px;padding:6px 12px"><p class="hint">회원 목록을 불러오는 중…</p></div>' +
      '<p class="hint">아무도 고르지 않으면 등급·공개 설정만 따릅니다. 한 명이라도 고르면 그 회원(과 관리자)만 볼 수 있어요.</p></div>' +
      '<div class="check-row"><div><div class="ct">공개 게시판</div><div class="cs">끄면 지정 등급만 볼 수 있습니다</div></div><button type="button" class="switch ' + (b.is_public ? 'on' : '') + '" id="bsPublic"></button></div>' +
      '<div class="check-row"><div><div class="ct">댓글 허용</div></div><button type="button" class="switch ' + (b.allow_comment ? 'on' : '') + '" id="bsComment"></button></div>' +
      '<div class="check-row"><div><div class="ct">파일·사진 첨부</div></div><button type="button" class="switch ' + (b.allow_attachment ? 'on' : '') + '" id="bsAttach"></button></div>' +
      (editing ? '' : '<div class="check-row"><div><div class="ct">메뉴에도 자동 등록</div><div class="cs">하단 메뉴에 이 게시판을 추가합니다</div></div><button type="button" class="switch on" id="bsMenu"></button></div>');

    var root = C.sheet({
      title: editing ? '게시판 설정' : '새 게시판',
      subtitle: '설정은 즉시 게시판 화면에 반영됩니다',
      body: body,
      footer: (editing ? '<button type="button" class="btn danger" id="bsDel">삭제</button>' : '') +
        '<button type="button" class="btn primary" id="bsSave">' + (editing ? '저장' : '게시판 만들기') + '</button>',
      onMount: mount
    });
    if (!root) return;

    function mount(bodyEl) {
      var memberBox = C.util.qs('#bsMembers', bodyEl);
      if (memberBox) {
        C.members.load().then(function (members) {
          if (!members.length) { memberBox.innerHTML = '<p class="hint">회원 목록을 불러올 수 없지만, 저장은 그대로 할 수 있습니다.</p>'; return; }
          memberBox.innerHTML = members.map(function (m) {
            return '<label class="mini-row" style="cursor:pointer"><span style="flex:1;font-size:13px;font-weight:700">' + C.util.esc(m.name || '이름 없음') + '</span>' +
              '<input type="checkbox" class="cb" data-member="' + C.util.esc(m.id) + '"' + ((b.allowed_user_ids || []).indexOf(m.id) > -1 ? ' checked' : '') + '></label>';
          }).join('');
        });
      }
      var flags = { is_public: !!b.is_public, allow_comment: !!b.allow_comment, allow_attachment: !!b.allow_attachment, menu: true };
      [['bsPublic', 'is_public'], ['bsComment', 'allow_comment'], ['bsAttach', 'allow_attachment'], ['bsMenu', 'menu']].forEach(function (pair) {
        var el = C.util.qs('#' + pair[0], bodyEl);
        if (!el) return;
        el.addEventListener('click', function () {
          flags[pair[1]] = !flags[pair[1]];
          el.classList.toggle('on', flags[pair[1]]);
        });
      });
      ['bsReadRoles', 'bsWriteRoles'].forEach(function (id) {
        C.util.qsa('#' + id + ' [data-role]', bodyEl).forEach(function (btn) {
          btn.addEventListener('click', function () { btn.classList.toggle('on'); });
        });
      });

      var bsDel = C.util.qs('#bsDel', root);
      if (bsDel) bsDel.addEventListener('click', async function () {
        var ok = await C.confirm({
          title: '게시판 삭제',
          message: '「' + b.title + '」 게시판과 게시글·댓글을 삭제할까요? 이 게시판을 연결한 메뉴도 함께 정리됩니다. 되돌릴 수 없습니다.',
          confirmText: '삭제', danger: true
        });
        if (!ok) return;
        try {
          var posts = await C.db.select('cms_posts', { eq: { board_id: b.id } });
          for (var i = 0; i < posts.length; i++) {
            var cms = await C.db.select('cms_comments', { eq: { post_id: posts[i].id } });
            for (var j = 0; j < cms.length; j++) await C.db.remove('cms_comments', cms[j].id);
            await C.db.remove('cms_posts', posts[i].id);
          }
          var linked = (C.state.menus || []).filter(function (m) { return m.link_type === 'board' && String(m.target_id) === String(b.id); });
          for (var k = 0; k < linked.length; k++) await C.db.remove('cms_menus', linked[k].id);
          await C.db.remove('cms_boards', b.id);
          await C.audit('menu_change', 'cms_boards', b.id, { action: 'delete_board', title: b.title });
          await C.layout.load();
          C.closeSheet();
          if (C.app.route && C.app.route.def.admin) C.app.refresh();
          else C.app.go('#/home');
          C.toast('게시판을 삭제했어요');
        } catch (e) { C.toast('삭제 실패: ' + (e.message || '권한을 확인해 주세요')); }
      });

      C.util.qs('#bsSave', root).addEventListener('click', async function () {
        var title = C.util.qs('#bsTitle', bodyEl).value.trim();
        if (!title) { C.toast('게시판 이름을 입력해 주세요'); return; }
        var cats = C.util.qs('#bsCats', bodyEl).value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        var payload = {
          title: title,
          description: C.util.qs('#bsDesc', bodyEl).value.trim(),
          board_type: C.util.qs('#bsType', bodyEl).value,
          categories: cats,
          is_public: flags.is_public,
          allow_comment: flags.allow_comment,
          allow_attachment: flags.allow_attachment,
          read_roles: C.util.qsa('#bsReadRoles [data-role].on', bodyEl).map(function (x) { return x.getAttribute('data-role'); }),
          write_roles: C.util.qsa('#bsWriteRoles [data-role].on', bodyEl).map(function (x) { return x.getAttribute('data-role'); }),
          allowed_user_ids: C.util.qsa('#bsMembers [data-member]', bodyEl).filter(function (x) { return x.checked; }).map(function (x) { return x.getAttribute('data-member'); })
        };
        var btn = this; btn.disabled = true;
        try {
          if (editing) {
            await C.db.update('cms_boards', b.id, payload);
            await C.audit('menu_change', 'cms_boards', b.id, { action: 'update_board', title: title });
          } else {
            payload.sort_order = (C.state.boards || []).length + 1;
            var row = await C.db.insert('cms_boards', payload);
            await C.audit('menu_change', 'cms_boards', row && row.id, { action: 'create_board', title: title });
            if (flags.menu) {
              var sibs = C.menus.childrenOf(null);
              await C.db.insert('cms_menus', {
                parent_id: null,
                title: title,
                icon: typeMeta(payload.board_type).icon,
                sort_order: (C.state.menus || []).length + 1,
                device_scope: 'all',
                link_type: 'board',
                target_id: row && row.id,
                access_mode: 'public',
                allowed_roles: [],
                is_visible: true
              });
            }
          }
          await C.layout.load();
          C.closeSheet();
          C.app.refresh();
          C.toast(editing ? '게시판을 수정했어요' : '게시판을 만들었어요');
        } catch (e) {
          C.toast('저장 실패: ' + (e.message || '권한을 확인해 주세요'));
          btn.disabled = false;
        }
      });
    }
  }

  /* ---------------- 관리자: 게시판 목록 ---------------- */
  async function renderAdminBoards(root) {
    root.innerHTML = '<div class="admin-head"><h2>게시판 통합 관리</h2>' +
      '<button class="btn primary small" id="boardAdd">+ 게시판 만들기</button>' +
      '<p class="desc">게시판을 원하는 만큼 만들고 종류·권한·댓글·첨부를 설정할 수 있어요. 만들 때 메뉴 자동 등록을 켜면 하단 메뉴에도 바로 나타납니다.</p></div>' +
      '<div id="boardCards" class="admin-grid"></div>';
    C.util.qs('#boardAdd', root).addEventListener('click', function () { openBoardSheet(null); });
    var box = C.util.qs('#boardCards', root);
    var boards = (C.state.boards || []).slice().sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
    if (!boards.length) {
      box.innerHTML = '<div class="empty"><div class="e-ico">🧩</div><div class="e-t">게시판이 없습니다</div><div class="e-s">게시판 만들기로 첫 게시판을 추가해 보세요.</div></div>';
      return;
    }
    var counts = {};
    await Promise.all(boards.map(async function (b) {
      try { var rows = await C.db.select('cms_posts', { eq: { board_id: b.id } }); counts[b.id] = rows.length; }
      catch (e) { counts[b.id] = '-'; }
    }));
    box.innerHTML = boards.map(function (b) {
      var meta = typeMeta(b.board_type);
      return '<div class="card"><div style="display:flex;align-items:center;gap:10px">' +
        '<span class="mico" style="width:40px;height:40px;font-size:19px">' + meta.icon + '</span>' +
        '<div style="flex:1;min-width:0"><div style="font-size:16px;font-weight:800">' + C.util.esc(b.title) + '</div>' +
        '<div style="font-size:12px;color:var(--faint);font-weight:600;margin-top:2px">' + meta.label + ' · 글 ' + (counts[b.id] === undefined ? '-' : counts[b.id]) + '개</div></div>' +
        '<button class="icon-btn" data-edit-board="' + C.util.esc(b.id) + '">✎</button></div>' +
        '<div style="font-size:13px;color:var(--sub);margin-top:9px;font-weight:500">' + C.util.esc(b.description || '설명 없음') + '</div>' +
        '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:10px">' +
        (b.is_public ? '<span class="tag green">공개</span>' : '<span class="tag red">비공개</span>') +
        (b.allow_comment ? '<span class="tag blue">댓글</span>' : '<span class="tag">댓글 없음</span>') +
        (b.allow_attachment ? '<span class="tag blue">첨부</span>' : '<span class="tag">첨부 없음</span>') +
        ((b.categories || []).map(function (c) { return '<span class="tag">' + C.util.esc(c) + '</span>'; }).join('')) +
        '</div>' +
        '<div class="btn-row" style="margin-top:12px">' +
        '<button class="btn outline small" data-open-board="' + C.util.esc(b.id) + '">게시판 열기</button>' +
        '<button class="btn outline small" data-manage-posts="' + C.util.esc(b.id) + '">글 관리</button>' +
        '</div></div>';
    }).join('');
    C.util.qsa('[data-edit-board]', box).forEach(function (btn) {
      btn.addEventListener('click', function () { openBoardSheet(boardById(btn.getAttribute('data-edit-board'))); });
    });
    C.util.qsa('[data-open-board]', box).forEach(function (btn) {
      btn.addEventListener('click', function () { C.app.go('#/board/' + btn.getAttribute('data-open-board')); });
    });
    C.util.qsa('[data-manage-posts]', box).forEach(function (btn) {
      btn.addEventListener('click', function () { C.app.go('#/admin/posts?board=' + btn.getAttribute('data-manage-posts')); });
    });
  }

  /* ---------------- 관리자: 글 관리 ---------------- */
  async function renderAdminPosts(root, _idParam, params) {
    params = params || {};
    var boards = C.state.boards || [];
    var selected = (params && params.board) || (boards[0] && boards[0].id) || '';
    root.innerHTML = '<div class="admin-head"><h2>게시글 관리</h2>' +
      '<p class="desc">숨김·상단 고정·수정·삭제를 한 화면에서 처리합니다. 숨김 글은 관리자만 볼 수 있어요.</p></div>' +
      '<div class="chips scroll" id="apBoards"></div>' +
      '<div class="toolbar"><input class="input" id="apSearch" placeholder="제목 검색" style="flex:1;min-width:150px">' +
      '<button class="btn outline small" id="apWrite">✏️ 글쓰기</button></div>' +
      '<div class="card tight" id="apList" style="padding:4px 16px"></div>';

    var chipBox = C.util.qs('#apBoards', root);
    boards.forEach(function (b) {
      var btn = C.util.el('<button type="button" class="' + (String(b.id) === String(selected) ? 'on' : '') + '">' + C.util.esc(b.title) + '</button>');
      btn.addEventListener('click', function () { C.app.go('#/admin/posts?board=' + b.id); });
      chipBox.appendChild(btn);
    });
    var board = boardById(selected);
    if (!board) {
      C.util.qs('#apList', root).innerHTML = '<div class="empty" style="background:transparent"><div class="e-s">게시판을 먼저 만들어 주세요.</div></div>';
      return;
    }
    var q = '';
    var timer = null;
    C.util.qs('#apSearch', root).addEventListener('input', function (e) {
      clearTimeout(timer); q = e.target.value.trim(); timer = setTimeout(draw, 200);
    });
    C.util.qs('#apWrite', root).addEventListener('click', function () { openPostSheet(board, null); });

    async function draw() {
      var listBox = C.util.qs('#apList', root);
      var posts = [];
      try {
        posts = await C.db.select('cms_posts', { eq: { board_id: board.id }, order: { col: 'created_at', asc: false } });
      } catch (e) { }
      if (q) {
        var needle = q.toLowerCase();
        posts = posts.filter(function (p) { return ((p.title || '') + ' ' + (p.content || '')).toLowerCase().indexOf(needle) > -1; });
      }
      posts.sort(function (a, b) {
        if (!!a.is_pinned !== !!b.is_pinned) return a.is_pinned ? -1 : 1;
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      });
      if (!posts.length) {
        listBox.innerHTML = '<div class="empty" style="background:transparent"><div class="e-ico">📄</div><div class="e-t">게시글이 없습니다</div></div>';
        return;
      }
      listBox.innerHTML = posts.map(function (p) {
        return '<div class="menu-row" style="align-items:flex-start">' +
          '<div class="mgrow"><div class="mt">' + C.util.esc(p.title) +
          (p.is_pinned ? ' <span class="tag blue">고정</span>' : '') + (p.is_hidden ? ' <span class="tag red">숨김</span>' : '') +
          (p.category ? ' <span class="tag">' + C.util.esc(p.category) + '</span>' : '') + '</div>' +
          '<div class="ms"><span>' + C.util.esc(p.author_name || '협회') + '</span><span>·</span><span>' + C.util.fmtDate(p.created_at) + '</span></div></div>' +
          '<div class="acts">' +
          '<button class="icon-btn" data-pin="' + C.util.esc(p.id) + '" title="상단 고정" aria-label="상단 고정">📌</button>' +
          '<button class="icon-btn" data-hide="' + C.util.esc(p.id) + '" title="숨김" aria-label="숨김">' + (p.is_hidden ? '🙈' : '👁') + '</button>' +
          '<button class="icon-btn" data-open="' + C.util.esc(p.id) + '" title="열기" aria-label="열기">↗</button>' +
          '</div></div>';
      }).join('');
      C.util.qsa('[data-pin]', listBox).forEach(function (b) {
        b.addEventListener('click', async function () {
          var p = posts.filter(function (x) { return x.id === b.getAttribute('data-pin'); })[0];
          try { await C.db.update('cms_posts', p.id, { is_pinned: !p.is_pinned }); await C.audit('post_change', 'cms_posts', p.id, { action: 'pin' }); draw(); }
          catch (e) { C.toast('변경 실패: ' + e.message); }
        });
      });
      C.util.qsa('[data-hide]', listBox).forEach(function (b) {
        b.addEventListener('click', async function () {
          var p = posts.filter(function (x) { return x.id === b.getAttribute('data-hide'); })[0];
          try { await C.db.update('cms_posts', p.id, { is_hidden: !p.is_hidden }); await C.audit('post_change', 'cms_posts', p.id, { action: 'hide' }); draw(); }
          catch (e) { C.toast('변경 실패: ' + e.message); }
        });
      });
      C.util.qsa('[data-open]', listBox).forEach(function (b) {
        b.addEventListener('click', function () { C.app.go('#/post/' + b.getAttribute('data-open')); });
      });
    }
    draw();
  }

  C.boards = {
    byId: boardById,
    typeMeta: typeMeta,
    canRead: canRead,
    canWrite: canWrite,
    loadPosts: loadPosts,
    openBoardSheet: openBoardSheet,
    openPostSheet: openPostSheet
  };
  C.views = C.views || {};
  C.views.board = renderBoard;
  C.views.post = renderPost;
  C.views.adminBoards = renderAdminBoards;
  C.views.adminPosts = renderAdminPosts;
})();
