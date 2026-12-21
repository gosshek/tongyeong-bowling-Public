/* =========================================================================
 * 통영시볼링협회 통합 CMS · 데이터/인증 코어 (js/supabase-client.js)
 * - Supabase Auth + REST(cms_* 테이블) 연결
 * - cms_* 테이블이 아직 없을 때(404/PGRST205)는 localStorage 미리보기 모드로
 *   자동 전환해 모든 관리자 화면을 그대로 시험할 수 있게 한다.
 * - 기존 운영 테이블(profiles/roster_data/score_entries/notices...)은 읽기 외에
 *   절대 쓰지 않는다. 쓰기는 cms_* 테이블과 Storage(cms-files)만 사용한다.
 * ========================================================================= */
(function (global) {
  'use strict';

  var CONFIG = {
    // 12/20까지 진우볼링(Gosshek)과 완전 분리 · 12/21 통합 시 false로 전환
    STANDALONE_PREVIEW: false,
    SUPABASE_URL: 'https://xcfeppwchecuoemxngkv.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_rvyqDlExZgnxvEyNJm1X9w_AYrB2dpC',
    STORAGE_BUCKET: 'cms-files',
    PREVIEW_KEY: 'tyba_cms_preview_v2',
    SESSION_KEY: 'tyba_cms_session_v1',
    PREVIEW_ADMIN_KEY: 'tyba_cms_preview_admin_v1',
    PERM_KEYS: ['menu_access', 'board_read', 'post_write', 'post_edit', 'post_delete',
      'member_manage', 'tournament_manage', 'roster_manage', 'score_input',
      'notice_manage', 'site_edit'],
    PERM_LABELS: {
      menu_access: '메뉴 접근', board_read: '게시판 읽기', post_write: '게시글 작성',
      post_edit: '게시글 수정', post_delete: '게시글 삭제', member_manage: '회원 관리',
      tournament_manage: '대회 관리', roster_manage: '참가자 관리', score_input: '점수 입력',
      notice_manage: '공지사항 관리', site_edit: '홈페이지 편집'
    },
    ROLE_LEGACY_MAP: { admin: 'super_admin', super_admin: 'super_admin', assoc_admin: 'assoc_admin', officer: 'assoc_officer', assoc_officer: 'assoc_officer', captain: 'captain', member: 'member', guest: 'guest', '관리자': 'super_admin', '상주임원': 'assoc_officer', '협회임원': 'assoc_officer', '클럽장': 'captain', '일반회원': 'member' }
  };

  var state = {
    mode: 'preview',          // 'live' | 'preview'
    modeReason: 'missing_tables', // 'missing_tables' | 'offline' | 'live'
    booted: false,
    session: null,            // { access_token, refresh_token, expires_at, user }
    user: null,               // { id, email, name }
    profile: null,            // profiles row (id, name, role)
    roles: [],
    roleKey: 'guest',
    perms: {},
    menus: [], boards: [], site: null, blocks: [], tournaments: [],
    storageOk: null
  };

  /* ---------------- 기본 유틸 ---------------- */
  function esc(v) {
    if (v === null || v === undefined) return '';
    return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clone(o) { return o === undefined ? o : JSON.parse(JSON.stringify(o)); }
  function uid() {
    if (global.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(iso, withTime) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var s = (d.getMonth() + 1) + '.' + pad(d.getDate());
    if (withTime !== false) s += ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    return s;
  }
  function fmtFull(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function relTime(iso) {
    if (!iso) return '';
    var t = new Date(iso).getTime();
    if (isNaN(t)) return String(iso);
    var diff = Math.round((Date.now() - t) / 1000);
    if (diff < 60) return '방금 전';
    if (diff < 3600) return Math.floor(diff / 60) + '분 전';
    if (diff < 86400) return Math.floor(diff / 3600) + '시간 전';
    if (diff < 86400 * 7) return Math.floor(diff / 86400) + '일 전';
    return fmtDate(iso, false);
  }
  function el(html) {
    var d = document.createElement('div');
    d.innerHTML = String(html).trim();
    return d.firstElementChild;
  }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function safeJson(txt) { try { return txt ? JSON.parse(txt) : null; } catch (e) { return null; } }
  function lsGet(k) { try { return global.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { global.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { global.localStorage.removeItem(k); } catch (e) { } }

  /* ---------------- 이벤트 버스 ---------------- */
  var bus = {
    _m: {},
    on: function (evt, fn) { (this._m[evt] = this._m[evt] || []).push(fn); return fn; },
    off: function (evt, fn) { var a = this._m[evt] || []; var i = a.indexOf(fn); if (i > -1) a.splice(i, 1); },
    emit: function (evt, data) { (this._m[evt] || []).slice().forEach(function (fn) { try { fn(data); } catch (e) { console.warn(e); } }); }
  };

  /* ---------------- 토스트 / 바텀시트 ---------------- */
  var toastTimer = null;
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  var sheetState = { root: null, onClose: null, dirty: false };
  function requestCloseSheet() {
    if (sheetState.dirty && !global.confirm('작성 중인 내용이 있습니다.\n닫으면 저장되지 않은 내용은 사라집니다. 닫을까요?')) return;
    closeSheet();
  }
  function sheet(opts) {
    opts = opts || {};
    var root = document.getElementById('sheetRoot');
    if (!root) { toast('시트를 표시할 수 없습니다'); return null; }
    closeSheet(true);
    root.hidden = false;
    root.innerHTML =
      '<div class="sheet-backdrop" data-sheet-close></div>' +
      '<div class="sheet' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.title || '설정') + '">' +
      '<div class="sheet-grip"></div>' +
      '<div class="sheet-head"><div><h3>' + esc(opts.title || '') + '</h3>' +
      (opts.subtitle ? '<p class="ssub">' + esc(opts.subtitle) + '</p>' : '') +
      '</div><button type="button" class="sheet-close" data-sheet-close aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body">' + (opts.body || '') + '</div>' +
      (opts.footer ? '<div class="sheet-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    requestAnimationFrame(function () { root.classList.add('open'); });
    sheetState.dirty = false;
    if (!root.dataset.dirtyBound) {
      root.dataset.dirtyBound = '1';
      root.addEventListener('input', function () { sheetState.dirty = true; });
      root.addEventListener('change', function () { sheetState.dirty = true; });
    }
    qsa('[data-sheet-close]', root).forEach(function (b) {
      b.addEventListener('click', requestCloseSheet);
    });
    document.body.style.overflow = 'hidden';
    sheetState.onClose = opts.onClose || null;
    if (opts.onMount) opts.onMount(qs('.sheet-body', root), root);
    return root;
  }
  function closeSheet(immediate) {
    var root = document.getElementById('sheetRoot');
    if (!root || root.hidden) return;
    root.classList.remove('open');
    document.body.style.overflow = '';
    var cb = sheetState.onClose; sheetState.onClose = null; sheetState.dirty = false;
    var done = function () { root.hidden = true; root.innerHTML = ''; if (cb) { try { cb(); } catch (e) {} } };
    if (immediate) done(); else setTimeout(done, 180);
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') requestCloseSheet();
  });

  function confirmSheet(opts) {
    var sheetRoot = document.getElementById('sheetRoot');
    if (sheetRoot && !sheetRoot.hidden) {
      return new Promise(function (resolve) {
        var wrap = document.createElement('div');
        wrap.className = 'confirm-root';
        wrap.innerHTML = '<div class="confirm-box" role="alertdialog" aria-modal="true">' +
          '<h3>' + esc(opts.title || '확인') + '</h3>' +
          '<p>' + esc(opts.message || '') + '</p>' +
          '<div class="btn-row"><button type="button" class="btn outline" data-c-no>취소</button>' +
          '<button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') + '" data-c-yes>' + esc(opts.confirmText || '확인') + '</button></div></div>';
        document.body.appendChild(wrap);
        function done(v) { wrap.remove(); resolve(v); }
        wrap.addEventListener('click', function (e) { if (e.target === wrap) done(false); });
        qs('[data-c-no]', wrap).addEventListener('click', function () { done(false); });
        qs('[data-c-yes]', wrap).addEventListener('click', function () { done(true); });
      });
    }
    return new Promise(function (resolve) {
      var okLabel = opts.confirmText || '확인';
      var root = sheet({
        title: opts.title || '확인',
        subtitle: opts.subtitle || '',
        body: '<p style="font-size:14.5px;font-weight:600;line-height:1.6;color:var(--sub);margin:4px 0 8px">' + esc(opts.message || '') + '</p>',
        footer: '<button type="button" class="btn outline" data-cancel>취소</button>' +
          '<button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') + '" data-ok>' + esc(okLabel) + '</button>',
        onClose: function () { resolve(false); }
      });
      if (!root) return resolve(false);
      qs('[data-cancel]', root).addEventListener('click', function () { resolve(false); closeSheet(); });
      qs('[data-ok]', root).addEventListener('click', function () { resolve(true); closeSheet(); });
    });
  }

  /* ---------------- 미리보기 시드 데이터 ---------------- */
  var perms = {
    super_admin: { menu_access: 1, board_read: 1, post_write: 1, post_edit: 1, post_delete: 1, member_manage: 1, tournament_manage: 1, roster_manage: 1, score_input: 1, notice_manage: 1, site_edit: 1 },
    assoc_admin: { menu_access: 1, board_read: 1, post_write: 1, post_edit: 1, post_delete: 1, member_manage: 1, tournament_manage: 1, roster_manage: 1, score_input: 1, notice_manage: 1, site_edit: 1 },
    assoc_officer: { menu_access: 1, board_read: 1, post_write: 1, post_edit: 1, post_delete: 0, member_manage: 0, tournament_manage: 1, roster_manage: 1, score_input: 1, notice_manage: 1, site_edit: 0 },
    captain: { menu_access: 1, board_read: 1, post_write: 1, post_edit: 0, post_delete: 0, member_manage: 0, tournament_manage: 0, roster_manage: 1, score_input: 0, notice_manage: 0, site_edit: 0 },
    member: { menu_access: 1, board_read: 1, post_write: 1, post_edit: 0, post_delete: 0, member_manage: 0, tournament_manage: 0, roster_manage: 0, score_input: 0, notice_manage: 0, site_edit: 0 },
    guest: { menu_access: 1, board_read: 1, post_write: 0, post_edit: 0, post_delete: 0, member_manage: 0, tournament_manage: 0, roster_manage: 0, score_input: 0, notice_manage: 0, site_edit: 0 }
  };
  function boolPerms(p) { var o = {}; CONFIG.PERM_KEYS.forEach(function (k) { o[k] = !!p[k]; }); return o; }
  var SEED_ROLES = [
    { key: 'super_admin', name: '최고 관리자', rank_order: 1, is_system: true, permissions: boolPerms(perms.super_admin) },
    { key: 'assoc_admin', name: '협회 관리자', rank_order: 2, is_system: true, permissions: boolPerms(perms.assoc_admin) },
    { key: 'assoc_officer', name: '협회 임원', rank_order: 3, is_system: true, permissions: boolPerms(perms.assoc_officer) },
    { key: 'captain', name: '클럽장', rank_order: 4, is_system: true, permissions: boolPerms(perms.captain) },
    { key: 'member', name: '일반 회원', rank_order: 5, is_system: true, permissions: boolPerms(perms.member) },
    { key: 'guest', name: '비회원', rank_order: 6, is_system: true, permissions: boolPerms(perms.guest) }
  ];

  function seedData() {
    var now = Date.now();
    function iso(minus) { return new Date(now - (minus || 0)).toISOString(); }
    return {
      version: 1,
      cms_roles: clone(SEED_ROLES),
      cms_user_permissions: [
        { user_id: 'demo-user-1', cms_role: 'assoc_officer', overrides: {}, updated_at: iso(86400000) },
        { user_id: 'demo-user-2', cms_role: 'captain', overrides: { score_input: false }, updated_at: iso(86400000) }
      ],
      cms_menus: [
        { id: 'menu-home', parent_id: null, title: '홈', icon: '🏠', sort_order: 1, device_scope: 'all', link_type: 'home', target_id: null, access_mode: 'public', allowed_roles: [], is_visible: true, created_at: iso(90000000), updated_at: iso(90000000) },
        { id: 'menu-tournament', parent_id: null, title: '대회', icon: '🏆', sort_order: 2, device_scope: 'all', link_type: 'tournament', target_id: 'tourn-2026', access_mode: 'public', allowed_roles: [], is_visible: true, created_at: iso(90000000), updated_at: iso(90000000) },
        { id: 'menu-sangju', parent_id: null, title: '상주대회', icon: '🎳', sort_order: 3, device_scope: 'all', link_type: 'sangju', target_id: null, access_mode: 'public', allowed_roles: [], is_visible: true, created_at: iso(90000000), updated_at: iso(90000000) },
        { id: 'menu-notice', parent_id: null, title: '공지사항', icon: '📢', sort_order: 4, device_scope: 'all', link_type: 'board', target_id: 'board-notice', access_mode: 'public', allowed_roles: [], is_visible: true, created_at: iso(90000000), updated_at: iso(90000000) },
        { id: 'menu-board', parent_id: null, title: '협회 게시판', icon: '💬', sort_order: 5, device_scope: 'all', link_type: 'board', target_id: 'board-general', access_mode: 'public', allowed_roles: [], is_visible: true, created_at: iso(90000000), updated_at: iso(90000000) },
        { id: 'menu-gallery', parent_id: 'menu-board', title: '사진첩', icon: '📸', sort_order: 6, device_scope: 'all', link_type: 'board', target_id: 'board-gallery', access_mode: 'public', allowed_roles: [], is_visible: true, created_at: iso(90000000), updated_at: iso(90000000) },
        { id: 'menu-archive', parent_id: 'menu-board', title: '자료실', icon: '📁', sort_order: 7, device_scope: 'all', link_type: 'board', target_id: 'board-archive', access_mode: 'public', allowed_roles: [], is_visible: true, created_at: iso(90000000), updated_at: iso(90000000) }
      ],
      cms_boards: [
        { id: 'board-notice', title: '공지사항', description: '협회 공지와 대회 안내를 확인하세요', board_type: 'notice', categories: ['공지', '대회'], is_public: true, allow_comment: true, allow_attachment: true, read_roles: [], write_roles: ['super_admin', 'assoc_admin', 'assoc_officer'], allowed_user_ids: [], sort_order: 1, created_at: iso(90000000) },
        { id: 'board-general', title: '협회 게시판', description: '협회 회원 누구나 글을 남길 수 있어요', board_type: 'general', categories: ['자유', '질문'], is_public: true, allow_comment: true, allow_attachment: true, read_roles: [], write_roles: [], allowed_user_ids: [], sort_order: 2, created_at: iso(90000000) },
        { id: 'board-gallery', title: '사진첩', description: '대회·행사 사진을 모아 둡니다', board_type: 'gallery', categories: ['대회', '행사'], is_public: true, allow_comment: true, allow_attachment: true, read_roles: [], write_roles: ['super_admin', 'assoc_admin', 'assoc_officer'], allowed_user_ids: [], sort_order: 3, created_at: iso(90000000) },
        { id: 'board-archive', title: '자료실', description: '대회 요강·양식 등 자료를 내려받으세요', board_type: 'archive', categories: ['양식', '요강'], is_public: true, allow_comment: false, allow_attachment: true, read_roles: [], write_roles: ['super_admin', 'assoc_admin', 'assoc_officer'], allowed_user_ids: [], sort_order: 4, created_at: iso(90000000) }
      ],
      cms_posts: [
        { id: 'post-notice-1', board_id: 'board-notice', author_id: null, author_name: '상주임원', category: '공지', title: '[샘플] 추가접수 마감 안내', content: '추가접수는 12월 15일 18:00까지 받습니다.\n마감 후 사다리 추첨으로 조를 확정하며, 결과는 게시판에 올려 드립니다.', attachments: [], is_pinned: true, is_hidden: false, created_at: iso(5400000), updated_at: iso(5400000) },
        { id: 'post-notice-2', board_id: 'board-notice', author_id: null, author_name: '협회', category: '대회', title: '[샘플] 대회 안내', content: '일시: 12월 20일 09:30\n장소: 진우볼링장\n종목: 3인조(1·2조/3조), 2인조 스카치, 혼성 나인핀\n\n참가 명단과 레인 배정은 대회 화면에서 확인하실 수 있습니다.', attachments: [], is_pinned: false, is_hidden: false, created_at: iso(3 * 86400000), updated_at: iso(3 * 86400000) },
        { id: 'post-general-1', board_id: 'board-general', author_id: null, author_name: '상주임원', category: '자유', title: '[샘플] 대회 요강 및 레인 배정 안내', content: '종목·조·게임 수와 레인 배정을 확인하세요.\n문의는 협회 임원에게 연락 주시면 됩니다.', attachments: [], is_pinned: false, is_hidden: false, created_at: iso(3600000), updated_at: iso(3600000) },
        { id: 'post-gallery-1', board_id: 'board-gallery', author_id: null, author_name: '협회', category: '대회', title: '[샘플] 정기대회 준비 현장', content: '대회 준비 현장 사진입니다. 다음 대회 사진도 많이 올려 주세요.', attachments: [], is_pinned: false, is_hidden: false, created_at: iso(2 * 86400000), updated_at: iso(2 * 86400000) }
      ],
      cms_comments: [
        { id: 'comment-1', post_id: 'post-general-1', author_id: null, author_name: '볼매 클럽장', content: '레인 배정 확인했습니다. 감사합니다!', created_at: iso(1800000) }
      ],
      cms_site_settings: [{
        id: 'main', site_title: '통영시볼링협회', site_subtitle: '협회 대회 접수 · 명단 · 실시간 순위',
        logo_url: '', banner_url: '', show_notice: true,
        shortcuts: [
          { icon: '📢', label: '대회 공지', color: '#2f7de1', link: '#/board/board-notice' },
          { icon: '📝', label: '상주대회', color: '#00a98f', link: '#/sangju' },
          { icon: '📋', label: '참가 명단', color: '#f59e0b', link: '#/sangju' },
          { icon: '🏅', label: '실시간 순위', color: '#f04452', link: '#/sangju' },
          { icon: '📺', label: '스코어보드', color: '#7c5ce0', link: '#/sangju' },
          { icon: '💬', label: '협회 게시판', color: '#34a853', link: '#/board/board-general' }
        ],
        updated_at: iso(90000000)
      }],
      cms_home_blocks: [
        { id: 'block-event', block_type: 'event_card', title: '대회 카드', sort_order: 1, is_visible: true, config: { title: '2027 1분기 상주연합대회', sub: '일시 미정 · 진우볼링장', badge: '준비중', link: '#/sangju' } },
        { id: 'block-notice', block_type: 'notice', title: '공지', sort_order: 2, is_visible: true, config: {} },
        { id: 'block-progress', block_type: 'progress', title: '접수 현황', sort_order: 3, is_visible: true, config: { note: '샘플 데이터', items: [ { name: '3인조 1·2조', cur: 24, max: 24, unit: '팀' }, { name: '3인조 3조', cur: 12, max: 12, unit: '팀' }, { name: '2인조 스카치', cur: 35, max: 36, unit: '팀' }, { name: '혼성 나인핀', cur: 83, max: 96, unit: '명', hideMax: true } ] } },
        { id: 'block-shortcuts', block_type: 'shortcuts', title: '바로가기', sort_order: 4, is_visible: true, config: {} },
        { id: 'block-rank', block_type: 'live_rank', title: '실시간 순위', sort_order: 5, is_visible: true, config: { note: '샘플 데이터', items: [ { rank: 1, name: '임팩트', score: 1248 }, { rank: 2, name: '예스', score: 1196 }, { rank: 3, name: '볼매', score: 1152 } ] } },
        { id: 'block-feed', block_type: 'board_feed', title: '협회 게시판', sort_order: 6, is_visible: true, config: { board_id: 'board-general', limit: 2 } }
      ],
      cms_tournaments: [
        { id: 'tourn-2027-1', title: '2027 1분기 상주연합대회', season: '2027-1', event_date: '', venue: '진우볼링장', status: 'draft', config_ref: '', config: {}, created_at: iso(90000000) }
      ],
      cms_clubs: ['임팩트','온누리','유니크','예스','핀플로우','나포리','브루클린','조이','허리케인','볼매','피닉스'].map(function(n,i){return{id:'club-'+(i+1),name:n,sort_order:i+1,is_active:true};}),
      cms_audit_logs: [
        { id: 1, actor_id: null, actor_name: '시스템', action: 'backup_restore', target_type: 'cms', target_id: 'preview', detail: { note: '미리보기 기본 데이터가 준비되었습니다' }, created_at: iso(600000) }
      ],
      // 미리보기용 가상 회원 (실제 협회 회원 정보가 아닙니다)
      profiles: [
        { id: 'demo-user-1', name: '홍길동', role: 'officer' },
        { id: 'demo-user-2', name: '성춘향', role: 'captain' },
        { id: 'demo-user-3', name: '이몽룡', role: 'member' },
        { id: 'demo-user-4', name: '김삿갓', role: 'member' }
      ]
    };
  }

  /* ---------------- 미리보기 저장소 ---------------- */
  var pv = null;
  function pvStore() {
    if (pv) return pv;
    var raw = lsGet(CONFIG.PREVIEW_KEY);
    var parsed = safeJson(raw);
    if (!parsed || !parsed.cms_menus) { parsed = seedData(); lsSet(CONFIG.PREVIEW_KEY, JSON.stringify(parsed)); }
    pv = parsed;
    return pv;
  }
  function pvSave() { if (pv) lsSet(CONFIG.PREVIEW_KEY, JSON.stringify(pv)); }
  function resetPreview() {
    pv = seedData(); pvSave();
    lsDel(CONFIG.PREVIEW_ADMIN_KEY);
    try {
      Object.keys(global.localStorage).forEach(function (k) {
        if (k.indexOf('cms-sangju') === 0 || k.indexOf('cms-draft-') === 0) lsDel(k);
      });
    } catch (e) { }
    state.user = null; state.profile = null; state.roleKey = 'guest'; state.perms = clone(perms.guest);
    bus.emit('auth');
  }

  function pvMatch(row, opts) {
    opts = opts || {};
    var eq = opts.eq || {}, inn = opts.in || {};
    for (var k in eq) {
      if (eq[k] === null || eq[k] === undefined) { if (row[k] !== null && row[k] !== undefined) return false; }
      else if (String(row[k]) !== String(eq[k])) return false;
    }
    for (var c in inn) {
      var arr = inn[c] || [];
      if (arr.indexOf(row[c]) === -1) return false;
    }
    if (opts.search) {
      var text = String(row[opts.search.col] || '').toLowerCase();
      if (text.indexOf(String(opts.search.q || '').toLowerCase()) === -1) return false;
    }
    return true;
  }
  function pvSelect(table, opts) {
    opts = opts || {};
    var rows = (pvStore()[table] || []).filter(function (r) { return pvMatch(r, opts); }).map(clone);
    if (opts.order) {
      var col = opts.order.col, asc = opts.order.asc !== false;
      rows.sort(function (a, b) {
        var av = a[col], bv = b[col];
        if (av === null || av === undefined) av = '';
        if (bv === null || bv === undefined) bv = '';
        if (typeof av === 'number' && typeof bv === 'number') return asc ? av - bv : bv - av;
        return asc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
      });
    }
    if (opts.limit) rows = rows.slice(0, opts.limit);
    return rows;
  }
  function pvInsert(table, row) {
    var store = pvStore();
    store[table] = store[table] || [];
    var item = clone(row);
    if (!item.id) item.id = (table === 'cms_audit_logs') ? (store[table].length + 1) : uid();
    if (!item.created_at) item.created_at = new Date().toISOString();
    if (table !== 'cms_audit_logs' && !item.updated_at) item.updated_at = item.created_at;
    store[table].push(item);
    pvSave();
    return clone(item);
  }
  function pvUpdate(table, id, patch, keyCol) {
    var store = pvStore();
    var list = store[table] || [];
    var key = keyCol || 'id';
    var found = null;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i][key]) === String(id)) { found = list[i]; break; }
    }
    if (!found) throw new Error(table + ' 항목을 찾을 수 없습니다');
    Object.assign(found, clone(patch));
    if (table !== 'cms_audit_logs') found.updated_at = new Date().toISOString();
    pvSave();
    return clone(found);
  }
  function pvUpsert(table, row, conflictKey) {
    var store = pvStore();
    var list = store[table] = store[table] || [];
    var key = conflictKey || 'id';
    for (var i = 0; i < list.length; i++) {
      if (String(list[i][key]) === String(row[key])) {
        Object.assign(list[i], clone(row));
        if (table !== 'cms_audit_logs') list[i].updated_at = new Date().toISOString();
        pvSave();
        return clone(list[i]);
      }
    }
    return pvInsert(table, row);
  }
  function pvRemove(table, id, keyCol) {
    var store = pvStore();
    var list = store[table] || [];
    var key = keyCol || 'id';
    var before = list.length;
    store[table] = list.filter(function (r) { return String(r[key]) !== String(id); });
    pvSave();
    return before !== store[table].length;
  }

  /* ---------------- Supabase REST ---------------- */
  function CmsError(message, status, code, details) {
    var e = new Error(message || '요청 실패');
    e.status = status; e.code = code; e.details = details;
    return e;
  }
  function authToken() {
    if (state.session && state.session.access_token) return state.session.access_token;
    return CONFIG.SUPABASE_ANON_KEY;
  }
  function headers(extra) {
    return Object.assign({
      'apikey': CONFIG.SUPABASE_ANON_KEY,
      'Authorization': 'Bearer ' + authToken(),
      'Content-Type': 'application/json'
    }, extra || {});
  }
  function fetchTimeout(url, opt) {
    opt = opt || {};
    if (!global.AbortController) return fetch(url, opt);
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 12000);
    opt.signal = ctl.signal;
    return fetch(url, opt).then(function (r) { clearTimeout(timer); return r; },
      function (e) { clearTimeout(timer); throw e; });
  }
  async function rest(path, opt) {
    opt = opt || {};
    var res = await fetchTimeout(CONFIG.SUPABASE_URL + '/rest/v1/' + path, {
      method: opt.method || 'GET',
      headers: headers(Object.assign({ 'Prefer': opt.prefer || 'return=representation' }, opt.headers || {})),
      body: opt.body === undefined ? undefined : JSON.stringify(opt.body)
    });
    var text = await res.text();
    var data = safeJson(text);
    if (!res.ok) {
      throw CmsError((data && (data.message || data.hint)) || ('HTTP ' + res.status), res.status, data && data.code, data);
    }
    return data;
  }
  function buildQuery(opts) {
    opts = opts || {};
    var parts = [];
    parts.push('select=' + (opts.columns || '*'));
    var eq = opts.eq || {};
    Object.keys(eq).forEach(function (k) {
      var v = eq[k];
      if (v === null) parts.push(encodeURIComponent(k) + '=is.null');
      else parts.push(encodeURIComponent(k) + '=eq.' + encodeURIComponent(v));
    });
    var inn = opts.in || {};
    Object.keys(inn).forEach(function (k) {
      parts.push(encodeURIComponent(k) + '=in.(' + (inn[k] || []).map(encodeURIComponent).join(',') + ')');
    });
    if (opts.search) {
      parts.push(encodeURIComponent(opts.search.col) + '=ilike.' + encodeURIComponent('%' + opts.search.q + '%'));
    }
    if (opts.order) parts.push('order=' + encodeURIComponent(opts.order.col) + '.' + (opts.order.asc === false ? 'desc' : 'asc'));
    if (opts.limit) parts.push('limit=' + opts.limit);
    return parts.join('&');
  }

  var db = {
    select: async function (table, opts) {
      if (state.mode === 'preview') return pvSelect(table, opts);
      var q = buildQuery(opts);
      var data = await rest(table + (q ? '?' + q : ''));
      return Array.isArray(data) ? data : [];
    },
    insert: async function (table, row) {
      if (state.mode === 'preview') return pvInsert(table, row);
      var data = await rest(table, { method: 'POST', body: row });
      return Array.isArray(data) ? data[0] : data;
    },
    insertMany: async function (table, rows) {
      if (state.mode === 'preview') return rows.map(function (r) { return pvInsert(table, r); });
      var data = await rest(table, { method: 'POST', body: rows });
      return Array.isArray(data) ? data : [];
    },
    update: async function (table, id, patch, keyCol) {
      if (state.mode === 'preview') return pvUpdate(table, id, patch, keyCol);
      var key = keyCol || 'id';
      var data = await rest(table + '?' + encodeURIComponent(key) + '=eq.' + encodeURIComponent(id), { method: 'PATCH', body: patch });
      return Array.isArray(data) ? data[0] : data;
    },
    upsert: async function (table, row, conflictKey) {
      if (state.mode === 'preview') return pvUpsert(table, row, conflictKey);
      var key = conflictKey || 'id';
      var data = await rest(table + '?on_conflict=' + encodeURIComponent(key), {
        method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=representation'
      });
      return Array.isArray(data) ? data[0] : data;
    },
    remove: async function (table, id, keyCol) {
      if (state.mode === 'preview') return pvRemove(table, id, keyCol);
      var key = keyCol || 'id';
      await rest(table + '?' + encodeURIComponent(key) + '=eq.' + encodeURIComponent(id), { method: 'DELETE', prefer: 'return=minimal' });
      return true;
    }
  };

  /* ---------------- 연결 확인 ---------------- */
  async function probe() {
    if (CONFIG.STANDALONE_PREVIEW) {
      state.mode = 'preview'; state.modeReason = 'standalone'; return;
    }
    // cms_* 테이블 존재 여부를 읽기 요청 한 번으로 확인한다.
    try {
      var res = await fetchTimeout(CONFIG.SUPABASE_URL + '/rest/v1/cms_menus?select=id&limit=1', {
        headers: { 'apikey': CONFIG.SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + CONFIG.SUPABASE_ANON_KEY }
      });
      if (res.ok) { state.mode = 'live'; state.modeReason = 'live'; return; }
      var text = await res.text();
      var data = safeJson(text);
      var code = data && data.code;
      if (code === 'PGRST205' || /Could not find the table/i.test(text) || res.status === 404) {
        state.mode = 'preview'; state.modeReason = 'missing_tables'; return;
      }
      // 권한/인증 오류 등은 테이블이 있는 경우이므로 live로 두고 각 요청에서 안내
      state.mode = 'live'; state.modeReason = 'live';
    }
    catch (e) {
      state.mode = 'preview'; state.modeReason = 'offline';
    }
  }

  /* ---------------- 인증 ---------------- */
  function saveSession() { if (state.session) lsSet(CONFIG.SESSION_KEY, JSON.stringify(state.session)); else lsDel(CONFIG.SESSION_KEY); }

  async function authFetch(path, body) {
    var res = await fetch(CONFIG.SUPABASE_URL + '/auth/v1/' + path, {
      method: 'POST',
      headers: { 'apikey': CONFIG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    });
    var text = await res.text();
    var data = safeJson(text);
    if (!res.ok) {
      var msg = (data && (data.error_description || data.msg || data.message)) || '로그인에 실패했습니다';
      if (/Invalid login credentials/i.test(msg)) msg = '이메일 또는 비밀번호가 맞지 않습니다';
      if (/Email not confirmed/i.test(msg)) msg = '이메일 인증이 아직 완료되지 않았습니다';
      throw CmsError(msg, res.status, data && data.error);
    }
    return data;
  }
  function applyAuthPayload(data) {
    state.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + ((data.expires_in || 3600) * 1000),
      user: data.user ? { id: data.user.id, email: data.user.email } : (state.session && state.session.user)
    };
    state.user = state.session.user;
    saveSession();
  }
  async function refreshSession() {
    if (!state.session || !state.session.refresh_token) return false;
    if (state.session.expires_at && state.session.expires_at - 60000 > Date.now()) return true;
    try {
      var data = await authFetch('token?grant_type=refresh_token', { refresh_token: state.session.refresh_token });
      applyAuthPayload(data);
      return true;
    } catch (e) { state.session = null; state.user = null; saveSession(); return false; }
  }
  function legacyRoleKey(role) {
    var k = String(role || '').trim().toLowerCase().replace(/\s+/g, '');
    return CONFIG.ROLE_LEGACY_MAP[k] || CONFIG.ROLE_LEGACY_MAP[String(role || '').trim()] || 'member';
  }
  async function loadProfile() {
    if (!state.user) { state.profile = null; return null; }
    try {
      // 기존 사이트와 같은 컬럼만 읽는다(select=*는 컬럼 권한에 막힐 수 있음)
      var rows = await db.select('profiles', { columns: 'id,display_name,club_name,role,perms', eq: { id: state.user.id }, limit: 1 });
      state.profile = rows[0] || null;
    } catch (e) {
      try {
        var rows2 = await db.select('profiles', { columns: 'id,display_name,role', eq: { id: state.user.id }, limit: 1 });
        state.profile = rows2[0] || null;
      } catch (e2) { state.profile = null; }
    }
    if (state.profile) { state.profile.name = state.profile.display_name || state.profile.name; if (!state.user.name) state.user.name = state.profile.name; }
    return state.profile;
  }
  async function signIn(email, password) {
    if (state.mode === 'preview') throw CmsError('미리보기 모드에서는 테스트 관리자로 시작해 주세요');
    var data = await authFetch('token?grant_type=password', { email: email, password: password });
    applyAuthPayload(data);
    await loadProfile();
    loadPerms();
    await loadUserPermissions();
    bus.emit('auth');
    return state.user;
  }
  function previewSignIn() {
    state.user = { id: 'pv-admin', name: '이형용', email: 'preview@local', preview: true };
    state.profile = { id: 'pv-admin', name: '이형용', role: 'admin' };
    lsSet(CONFIG.PREVIEW_ADMIN_KEY, '1');
    loadPerms();
    bus.emit('auth');
    return state.user;
  }
  async function signOut() {
    if (state.mode === 'live' && state.session) {
      try {
        await fetch(CONFIG.SUPABASE_URL + '/auth/v1/logout', {
          method: 'POST',
          headers: { 'apikey': CONFIG.SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + authToken() }
        });
      } catch (e) { }
    }
    state.session = null; state.user = null; state.profile = null;
    saveSession(); lsDel(CONFIG.PREVIEW_ADMIN_KEY);
    loadPerms();
    bus.emit('auth');
  }

  /* ---------------- 권한 ---------------- */
  function roleByKey(key) {
    for (var i = 0; i < state.roles.length; i++) if (state.roles[i].key === key) return state.roles[i];
    return null;
  }
  function roleName(key) {
    var r = roleByKey(key);
    if (r) return r.name;
    var map = { super_admin: '최고 관리자', assoc_admin: '협회 관리자', assoc_officer: '협회 임원', captain: '클럽장', member: '일반 회원', guest: '비회원' };
    return map[key] || key || '비회원';
  }
  function loadPerms() {
    if (state.mode === 'preview') {
      state.roleKey = state.user ? 'super_admin' : 'guest';
      state._overrides = {};
    } else if (!state.user) {
      state.roleKey = 'guest'; state._overrides = {};
    } else {
      var legacy = state.profile && state.profile.role;
      state.roleKey = state.profile ? legacyRoleKey(legacy) : 'member';
      state._overrides = {};
      // cms_user_permissions는 비동기 로드(loadUserPermissions)
    }
    mergePerms();
  }
  async function loadUserPermissions() {
    if (state.mode !== 'live' || !state.user) return;
    try {
      var rows = await db.select('cms_user_permissions', { eq: { user_id: state.user.id }, limit: 1 });
      var row = rows[0];
      if (row) {
        // 기존 관리자/임원이 기본값 member 행 때문에 강등되지 않게 보호
        var legacyKey = state.profile ? legacyRoleKey(state.profile.role) : 'member';
        var rank = { super_admin: 1, assoc_admin: 2, assoc_officer: 3, captain: 4, member: 5, guest: 6 };
        var cmsKey = row.cms_role || state.roleKey;
        if ((legacyKey === 'super_admin' || legacyKey === 'assoc_officer') &&
            (rank[cmsKey] || 5) > (rank[legacyKey] || 5)) {
          state.roleKey = legacyKey;
        } else {
          state.roleKey = cmsKey;
        }
        state._overrides = row.overrides || {};
      }
    } catch (e) { /* 테이블/정책 없음 → 등급 기본값 사용 */ }
    mergePerms();
    bus.emit('auth');
  }
  function mergePerms() {
    var role = roleByKey(state.roleKey);
    var base = (role && role.permissions) || (permDefaults(state.roleKey));
    var out = {};
    CONFIG.PERM_KEYS.forEach(function (k) {
      var v = (state._overrides && Object.prototype.hasOwnProperty.call(state._overrides, k)) ? state._overrides[k] : base[k];
      out[k] = !!v;
    });
    state.perms = out;
  }
  function permDefaults(key) {
    var map = perms[key] || perms.guest;
    return boolPerms(map);
  }
  function can(key) { return !!state.perms[key]; }
  function isLoggedIn() { return !!state.user; }
  function isAdmin() { return can('site_edit') || can('member_manage'); }

  /* ---------------- 레이아웃 로드 ---------------- */
  async function safeSelect(table, opts) {
    try { return await db.select(table, opts); }
    catch (e) {
      if (e && (e.code === 'PGRST205' || /Could not find the table/i.test(e.message || ''))) {
        state.mode = 'preview'; state.modeReason = 'missing_tables';
      }
      console.warn('[CMS] ' + table + ' 읽기 실패:', e && e.message);
      return null;
    }
  }
  async function loadLayout() {
    var res = await Promise.all([
      safeSelect('cms_menus', { order: { col: 'sort_order', asc: true } }),
      safeSelect('cms_boards', { order: { col: 'sort_order', asc: true } }),
      safeSelect('cms_site_settings', { eq: { id: 'main' }, limit: 1 }),
      safeSelect('cms_home_blocks', { order: { col: 'sort_order', asc: true } }),
      safeSelect('cms_tournaments', { order: { col: 'created_at', asc: false } }),
      safeSelect('cms_roles', { order: { col: 'rank_order', asc: true } })
    ]);
    var menus = res[0], boards = res[1], site = res[2], blocks = res[3], tours = res[4], roles = res[5];
    // live 모드에서 아직 아무 데이터가 없으면 시드 기본값을 화면용으로 사용(저장은 관리자 동작 시)
    state.menus = menus || (state.mode === 'preview' ? pvSelect('cms_menus', { order: { col: 'sort_order', asc: true } }) : []);
    state.boards = boards || (state.mode === 'preview' ? pvSelect('cms_boards', { order: { col: 'sort_order', asc: true } }) : []);
    state.site = (site && site[0]) || (state.mode === 'preview' ? pvSelect('cms_site_settings', { limit: 1 })[0] : defaultSite());
    state.blocks = blocks || (state.mode === 'preview' ? pvSelect('cms_home_blocks', { order: { col: 'sort_order', asc: true } }) : []);
    state.tournaments = tours || (state.mode === 'preview' ? pvSelect('cms_tournaments', {}) : []);
    state.roles = (roles && roles.length) ? roles : clone(SEED_ROLES);
    // 다음 방문 첫 화면부터 같은 제목이 뜨도록 캐시 (제목 깜빡임 방지)
    if (state.site && state.site.site_title) lsSet('tyba_site_head_v1', JSON.stringify({ t: state.site.site_title, s: state.site.site_subtitle || '' }));
    if (state.mode === 'live' && state.user) mergePerms(); else loadPerms();
    bus.emit('layout');
  }
  function defaultSite() {
    return {
      id: 'main', site_title: '통영시볼링협회', site_subtitle: '협회 대회 접수 · 명단 · 실시간 순위',
      logo_url: '', banner_url: '', show_notice: true, shortcuts: []
    };
  }

  /* ---------------- 파일 업로드 ---------------- */
  function safeName(name) {
    return String(name || 'file').replace(/[^\w.\-가-힣]/g, '_').slice(-80);
  }
  async function uploadFile(file, boardId) {
    if (!file) return null;
    if (state.mode !== 'live') {
      return { name: file.name, size: file.size, type: file.type || '', url: '', preview: true };
    }
    var path = 'boards/' + (boardId || 'common') + '/' + Date.now() + '_' + safeName(file.name);
    var res = await fetch(CONFIG.SUPABASE_URL + '/storage/v1/object/' + CONFIG.STORAGE_BUCKET + '/' + encodeURI(path), {
      method: 'POST',
      headers: {
        'apikey': CONFIG.SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + authToken(),
        'x-upsert': 'true',
        'Content-Type': file.type || 'application/octet-stream'
      },
      body: file
    });
    if (!res.ok) {
      var t = await res.text();
      throw CmsError('파일 업로드 실패 (Storage 버킷 ' + CONFIG.STORAGE_BUCKET + ' 확인 필요)', res.status, null, t);
    }
    return {
      name: file.name, size: file.size, type: file.type || '', path: path,
      url: CONFIG.SUPABASE_URL + '/storage/v1/object/public/' + CONFIG.STORAGE_BUCKET + '/' + encodeURI(path)
    };
  }

  /* ---------------- 감사 로그 ---------------- */
  async function audit(action, targetType, targetId, detail) {
    var row = {
      actor_id: state.user && !state.user.preview ? state.user.id : null,
      actor_name: (state.user && state.user.name) || (state.profile && state.profile.name) || '비회원',
      action: action,
      target_type: targetType || '',
      target_id: targetId === undefined || targetId === null ? '' : String(targetId),
      detail: detail || {}
    };
    try { await db.insert('cms_audit_logs', row); }
    catch (e) { console.warn('[CMS] 로그 기록 실패:', e && e.message); }
  }

  /* ---------------- live 초기 데이터 생성 ---------------- */
  async function seedInitialData() {
    if (state.mode !== 'live') throw CmsError('미리보기 모드에서는 이미 기본 데이터가 준비되어 있습니다');
    var seed = seedData();
    var createdAt = new Date().toISOString();
    var boardIdMap = {}, menuIdMap = {};
    var boards = seed.cms_boards.map(function (b) {
      var id = uid(); boardIdMap[b.id] = id;
      var row = Object.assign({}, b, { id: id, created_at: createdAt });
      delete row.created_at; row.created_at = createdAt;
      return row;
    });
    var menus = seed.cms_menus.map(function (m) {
      var id = uid(); menuIdMap[m.id] = id;
      return Object.assign({}, m, {
        id: id,
        parent_id: m.parent_id ? (menuIdMap[m.parent_id] || null) : null,
        target_id: m.target_id ? (boardIdMap[m.target_id] || m.target_id) : null,
        created_at: createdAt, updated_at: createdAt
      });
    });
    var blocks = seed.cms_home_blocks.map(function (b) {
      var cfg = clone(b.config || {});
      if (cfg.board_id && boardIdMap[cfg.board_id]) cfg.board_id = boardIdMap[cfg.board_id];
      if (cfg.link === '#/board/' + Object.keys(boardIdMap)[0]) cfg.link = '#/board/' + boardIdMap['board-notice'];
      return Object.assign({}, b, { config: cfg });
    });
    var tours = seed.cms_tournaments.map(function (t) {
      return Object.assign({}, t, { id: uid(), created_at: createdAt });
    });
    var site = clone(seed.cms_site_settings[0]);
    site.shortcuts = (site.shortcuts || []).map(function (s) {
      var m = /^#\/board\/(.+)$/.exec(s.link || '');
      if (m && boardIdMap[m[1]]) s.link = '#/board/' + boardIdMap[m[1]];
      return s;
    });

    await db.upsert('cms_roles', seed.cms_roles[0], 'key');
    for (var i = 1; i < seed.cms_roles.length; i++) await db.upsert('cms_roles', seed.cms_roles[i], 'key');
    await db.insertMany('cms_boards', boards);
    await db.insertMany('cms_menus', menus);
    await db.insertMany('cms_home_blocks', blocks);
    await db.insertMany('cms_tournaments', tours);
    await db.upsert('cms_site_settings', site, 'id');
    await audit('site_change', 'cms', 'seed', { note: '기본 메뉴·게시판·홈 블록 생성' });
    await loadLayout();
    return { boards: boards.length, menus: menus.length, blocks: blocks.length, tournaments: tours.length };
  }

  /* ---------------- 내보내기 ---------------- */
  function CMSData(table) {
    return db.select(table, { order: { col: table === 'cms_audit_logs' ? 'created_at' : 'id', asc: true } });
  }
  async function exportAll() {
    var tables = ['cms_roles', 'cms_menus', 'cms_boards', 'cms_posts', 'cms_comments',
      'cms_site_settings', 'cms_home_blocks', 'cms_tournaments', 'cms_audit_logs'];
    var out = { exported_at: new Date().toISOString(), mode: state.mode, tables: {} };
    for (var i = 0; i < tables.length; i++) {
      try { out.tables[tables[i]] = await db.select(tables[i], {}); }
      catch (e) { out.tables[tables[i]] = { error: e.message }; }
    }
    return out;
  }

  /* ---------------- export ---------------- */
  global.CMS = {
    CONFIG: CONFIG,
    state: state,
    bus: bus,
    util: {
      esc: esc, el: el, uid: uid, clone: clone, fmtDate: fmtDate, fmtFull: fmtFull,
      relTime: relTime, qs: qs, qsa: qsa, lsGet: lsGet, lsSet: lsSet
    },
    db: db,
    clubEmail: function (club, name) {
      var slugs = {'온누리':'onnuri','유니크':'unique','예스':'yes','핀플로우':'pinflow','나포리':'napori','브루클린':'brooklyn','조이':'joy','허리케인':'hurricane','임팩트':'impact','피닉스':'phoenix','볼매':'bolmae'};
      var slug = slugs[club];
      if (!slug) { var h0=0,t0=String(club||''); for (var i=0;i<t0.length;i++) h0=(h0*31+t0.charCodeAt(i))%99991; slug='club'+h0; }
      var t=String(name||'').toLowerCase().replace(/\s+/g,''), h=0;
      for (var j=0;j<t.length;j++) h=(h*131+t.charCodeAt(j))%999983;
      return 'club-'+slug+'-'+h+'@jinwoo.local';
    },
    auth: {
      boot: async function () {
        if (state.booted) return state;
        await probe();
        if (state.mode === 'live') {
          var raw = safeJson(lsGet(CONFIG.SESSION_KEY));
          if (raw && raw.access_token) { state.session = raw; state.user = raw.user; await refreshSession(); }
        } else if (lsGet(CONFIG.PREVIEW_ADMIN_KEY) === '1') {
          state.user = { id: 'pv-admin', name: '이형용', email: 'preview@local', preview: true };
          state.profile = { id: 'pv-admin', name: '이형용', role: 'admin' };
        }
        await loadLayout();
        if (state.mode === 'live' && state.user) {
          await loadProfile();
          loadPerms();
          await loadUserPermissions();
        } else {
          loadPerms();
        }
        state.booted = true;
        bus.emit('boot', state);
        return state;
      },
      signIn: signIn,
      signOut: signOut,
      previewSignIn: previewSignIn,
      isLoggedIn: isLoggedIn
    },
    perms: {
      can: can,
      keys: CONFIG.PERM_KEYS,
      labels: CONFIG.PERM_LABELS,
      roleName: roleName,
      roleKey: function () { return state.roleKey; },
      role: roleByKey,
      legacyRoleKey: legacyRoleKey,
      isAdmin: isAdmin,
      reload: async function () { await loadLayout(); await loadUserPermissions(); }
    },
    layout: { load: loadLayout, defaultSite: defaultSite },
    files: { upload: uploadFile },
    audit: audit,
    seedInitialData: seedInitialData,
    exportAll: exportAll,
    resetPreview: resetPreview,
    toast: toast,
    sheet: sheet,
    closeSheet: closeSheet,
    confirm: confirmSheet
  };
})(window);
