/* ============================================================
   ميدياشير — واجهة التطبيق (app.js)
   تنقل داخلي دون إعادة تحميل، عرض الصفحات، النوافذ، والدردشة.
   ============================================================ */
(function () {
  'use strict';

  var MS = window.MS;
  var LS = MS.LS;
  var CFG = MS.CFG;
  var esc = MS.esc;
  var letterOf = MS.letterOf;
  var LocalStore = MS.LocalStore;
  var CloudStore = MS.CloudStore;
  var ServerStore = MS.ServerStore;

  var Store = (CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY) ? CloudStore : LocalStore;

  /* ------------------------- أدوات مساعدة ------------------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function ic(name, cls) { return '<svg class="icon' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>'; }

  var KEYS = {
    seen: 'ms2_seen',
    themePref: 'ms2_theme_pref',
    savedPrefix: 'ms2_saved_',
    cfg: 'ms2_cfg'
  };
  var VIEWS = ['home', 'explore', 'saved', 'notifications', 'profile', 'settings'];
  var VIEW_TITLES = {
    home: 'الرئيسية', explore: 'استكشاف', saved: 'المحفوظات',
    notifications: 'الإشعارات', profile: 'الملف الشخصي', settings: 'الإعدادات'
  };

  var state = {
    view: 'home',
    param: null,
    posts: [],
    profiles: [],
    messages: [],
    search: '',
    homeFilter: 'latest',
    exploreTag: null,
    openComments: {},
    drafts: {},
    pendingFocusPost: null,
    chatOpen: false,
    unread: 0,
    lastMsgCount: 0,
    adminTab: 'stats',
    themePref: 'light',
    effectiveTheme: 'light',
    authMode: 'signin'
  };

  var lastPostsSig = '';
  var lastProfilesSig = '';
  var lastFocused = null;
  var confirmResolve = null;
  var pickedFile = null;
  var previewUrl = null;
  var toastTimer = null;

  function toneOf(str) {
    var s = String(str || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % 6;
  }

  function avatarHtml(name, size) {
    return '<span class="avatar avatar--' + (size || 'md') + '" data-tone="' + toneOf(name) + '">' + esc(letterOf(name)) + '</span>';
  }

  function isAdminRole(user) { return !!user && user.role === 'admin'; }
  function profileOf(id) { return state.profiles.filter(function (p) { return p.id === id; })[0] || null; }
  function isAdminAuthor(authorId) {
    if (authorId === 'admin') return true;
    var p = profileOf(authorId);
    return !!(p && p.role === 'admin');
  }
  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }
  function fmtNum(n) { return Number(n || 0).toLocaleString('ar-EG'); }
  function excerpt(text, max) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function timeAgo(ts) {
    var t = typeof ts === 'number' ? ts : new Date(ts).getTime();
    var d = Math.floor((Date.now() - t) / 1000);
    if (isNaN(d)) return '';
    if (d < 45) return 'الآن';
    if (d < 3600) return 'منذ ' + Math.floor(d / 60) + ' دقيقة';
    if (d < 86400) return 'منذ ' + Math.floor(d / 3600) + ' ساعة';
    if (d < 2592000) return 'منذ ' + Math.floor(d / 86400) + ' يوم';
    return new Date(t).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function fullDate(ts) {
    return new Date(ts).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function setMsg(el, text, type) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'form-msg' + (text ? (type === 'success' ? ' is-success' : ' is-error') : '');
  }

  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }

  function copyText(text, okMsg) {
    var done = function () { toast(okMsg || 'تم النسخ'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, done) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      done();
    } catch (e) { toast('تعذر النسخ تلقائياً'); }
  }

  function setLoading(btn, loading, label) {
    if (!btn) return;
    btn.disabled = loading;
    btn.innerHTML = loading ? label + '<span class="spinner"></span>' : label;
  }

  function requireAuth(message) {
    if (Store.getUser()) return true;
    toast(message || 'سجّل الدخول أولاً.');
    openAuth('signin');
    return false;
  }

  /* ------------------------- المحفوظات ------------------------- */
  function getSavedIds() {
    var me = Store.getUser();
    var list = LS.get(KEYS.savedPrefix + (me ? me.id : 'guest'), []);
    return Array.isArray(list) ? list : [];
  }
  function toggleSavedPost(id) {
    var me = Store.getUser();
    if (!me) return false;
    var key = KEYS.savedPrefix + me.id;
    var ids = getSavedIds();
    if (ids.indexOf(id) >= 0) ids = ids.filter(function (x) { return x !== id; });
    else ids.unshift(id);
    LS.set(key, ids);
    return ids.indexOf(id) >= 0;
  }

  /* ------------------------- المظهر ------------------------- */
  var mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function initTheme() {
    var pref = null;
    try { pref = localStorage.getItem(KEYS.themePref); } catch (e) {}
    if (!pref) {
      var old = LS.get('ms2_theme', null);
      pref = old === 'dark' ? 'dark' : 'light';
    }
    if (['light', 'dark', 'system'].indexOf(pref) < 0) pref = 'light';
    state.themePref = pref;
    applyTheme();
    if (mediaDark && mediaDark.addEventListener) {
      mediaDark.addEventListener('change', function () { if (state.themePref === 'system') applyTheme(); });
    }
  }

  function applyTheme() {
    var eff = state.themePref === 'system' ? (mediaDark && mediaDark.matches ? 'dark' : 'light') : state.themePref;
    state.effectiveTheme = eff;
    document.documentElement.dataset.theme = eff;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', eff === 'dark' ? '#151C20' : '#FFFFFF');
    updateThemeControls();
  }

  function setThemePref(pref) {
    state.themePref = pref;
    try { localStorage.setItem(KEYS.themePref, pref); } catch (e) {}
    applyTheme();
  }

  function toggleTheme() { setThemePref(state.effectiveTheme === 'dark' ? 'light' : 'dark'); }

  function updateThemeControls() {
    var btn = $('#themeBtn');
    if (btn) btn.innerHTML = ic(state.effectiveTheme === 'dark' ? 'sun' : 'moon');
    $$('.theme-option').forEach(function (o) {
      var on = o.dataset.themeChoice === state.themePref;
      o.classList.toggle('is-active', on);
      o.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* ------------------------- حالة الاتصال ------------------------- */
  function updateModeUI() {
    var mode = Store.mode || 'local';
    var live = mode === 'cloud' || mode === 'server';
    var pill = $('#modePill');
    if (!pill) return;
    pill.classList.toggle('is-live', live);
    pill.title = mode === 'server'
      ? 'متصل بسيرفر ميدياشير وقاعدة بيانات SQLite'
      : (mode === 'cloud'
        ? 'متصل بقاعدة البيانات السحابية'
        : 'وضع تجريبي محلي — البيانات على جهازك فقط');
    $('#modeText').textContent = mode === 'server' ? 'سيرفر' : (mode === 'cloud' ? 'متصل' : 'تجريبي');
    var note = $('#localNote');
    if (note) note.hidden = live;
    var aboutBtn = $('#aboutSetupBtn');
    if (aboutBtn) aboutBtn.textContent = mode === 'server' ? 'تفاصيل السيرفر' : (mode === 'cloud' ? 'تفاصيل الاتصال السحابي' : 'كيف يعمل الاتصال؟');
  }

  /* ------------------------- النشاط والإشعارات ------------------------- */
  function buildActivity() {
    var items = [];
    state.posts.forEach(function (p) {
      items.push({
        type: 'post', time: p.created_at, postId: p.id, actorId: p.author_id, actorName: p.author_name,
        text: '<strong>' + esc(p.author_name) + '</strong> نشر منشوراً جديداً',
        excerpt: excerpt(p.body, 90)
      });
      (p.comments || []).forEach(function (c) {
        items.push({
          type: 'comment', time: c.created_at, postId: p.id, actorId: c.author_id, actorName: c.author_name,
          text: '<strong>' + esc(c.author_name) + '</strong> علّق على منشور ' + esc(p.author_name),
          excerpt: excerpt(c.body, 90)
        });
      });
    });
    items.sort(function (a, b) { return b.time - a.time; });
    return items.slice(0, 40);
  }

  function getUnreadActivityCount() {
    var me = Store.getUser();
    var seen = Number(LS.get(KEYS.seen, 0)) || 0;
    return buildActivity().filter(function (i) {
      return i.time > seen && (!me || i.actorId !== me.id);
    }).length;
  }

  function updateBadges() {
    var notifCount = getUnreadActivityCount();
    ['#notifBadge', '#sideNotifBadge'].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      if (notifCount > 0) { el.textContent = notifCount > 99 ? '99+' : String(notifCount); el.hidden = false; }
      else el.hidden = true;
    });
    ['#chatBadge', '#sideChatBadge'].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      if (state.unread > 0) { el.textContent = state.unread > 99 ? '99+' : String(state.unread); el.hidden = false; }
      else el.hidden = true;
    });
  }

  /* ------------------------- الهيدر والشريط الجانبي ------------------------- */
  function updateNavActive() {
    $$('.header-nav [data-nav], .nav-list [data-nav], .bottom-nav [data-nav]').forEach(function (a) {
      var on = a.dataset.nav === state.view;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  function renderSideAccount(me) {
    var box = $('#sideAccount');
    if (!box) return;
    if (me) {
      box.innerHTML =
        '<div class="account-card__main">' + avatarHtml(me.name, 'md') +
        '<div class="account-card__meta"><strong>' + esc(me.name) + '</strong><span dir="ltr">@' + esc(me.username || '') + '</span></div></div>' +
        '<button class="btn btn-ghost btn-sm btn-block" id="sideLogoutBtn" type="button">' + ic('logout') + ' تسجيل الخروج</button>';
    } else {
      box.innerHTML =
        '<div class="account-card__guest"><span class="avatar avatar--md" data-tone="0">' + ic('user') + '</span>' +
        '<div class="account-card__meta"><strong>زائر</strong><span>تصفّح المنصة كضيف</span></div></div>' +
        '<button class="btn btn-primary btn-sm btn-block" id="sideLoginBtn" type="button">تسجيل الدخول</button>';
    }
  }

  function updateChrome() {
    var me = Store.getUser();
    var logged = !!me;
    var admin = isAdminRole(me);

    var ha = $('#headerAvatar');
    if (ha) {
      if (logged) { ha.textContent = me.avatar || letterOf(me.name); }
      else { ha.innerHTML = ic('user'); }
    }
    var menuAvatar = $('#menuAvatar');
    if (menuAvatar) {
      menuAvatar.textContent = logged ? (me.avatar || letterOf(me.name)) : 'ز';
      menuAvatar.dataset.tone = logged ? String(toneOf(me.name)) : '0';
    }
    if ($('#menuName')) $('#menuName').textContent = logged ? me.name : '';
    if ($('#menuHandle')) $('#menuHandle').textContent = logged ? '@' + (me.username || '') : '';
    if ($('#menuAdminBtn')) $('#menuAdminBtn').hidden = !admin;
    if ($('#adminBtn')) $('#adminBtn').hidden = !admin;

    renderSideAccount(me);
    updateModeUI();
    updateBadges();
    updateNavActive();
  }

  /* ------------------------- التوجيه ------------------------- */
  function parseHash() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/').filter(Boolean);
    if (!parts.length) return { view: 'home', param: null };
    var v = decodeURIComponent(parts[0]);
    if (VIEWS.indexOf(v) < 0) return { view: 'home', param: null };
    return { view: v, param: parts[1] ? decodeURIComponent(parts[1]) : null };
  }

  function navigate(hash) {
    if (location.hash === hash) handleRoute(true);
    else location.hash = hash;
  }

  function handleRoute(force) {
    var r = parseHash();
    var changed = force || r.view !== state.view || r.param !== state.param;
    state.view = r.view;
    state.param = r.param;
    document.title = (VIEW_TITLES[state.view] || 'الرئيسية') + ' · ميدياشير';
    closeUserMenu();
    closePostMenus();
    if (changed) window.scrollTo(0, 0);
    renderView();
  }

  /* ------------------------- الصفحات ------------------------- */
  function heroDeco() {
    return '<svg class="hero-card__deco" viewBox="0 0 560 220" preserveAspectRatio="none" aria-hidden="true">' +
      '<g fill="none" stroke="currentColor" stroke-width="1.2" opacity=".18">' +
      '<circle cx="480" cy="20" r="120"/><circle cx="480" cy="20" r="76"/><circle cx="60" cy="220" r="96"/>' +
      '<path d="M300 220C344 140 424 118 560 118"/></g></svg>';
  }

  function viewHome() {
    var me = Store.getUser();
    var admin = isAdminRole(me);
    var hero = '';
    if (!me) {
      hero =
        '<section class="hero-card">' + heroDeco() +
        '<div class="hero-card__copy"><span class="eyebrow">مجتمع ميدياشير</span>' +
        '<h2>مساحتك لمشاركة ما يهمّك</h2>' +
        '<p>تابع المنشورات، تفاعل مع الأعضاء، وانضم إلى النقاش العام في مكان هادئ ومنظّم.</p></div>' +
        '<div class="hero-card__actions">' +
        '<button class="btn btn-primary" type="button" data-open-auth="signup">إنشاء حساب</button>' +
        '<button class="btn btn-ghost" type="button" data-open-auth="signin">تسجيل الدخول</button>' +
        '</div></section>';
    }
    var composer = '';
    if (admin) {
      composer =
        '<section class="composer" aria-label="إنشاء منشور">' +
        '<div class="composer__top">' + avatarHtml(me.name, 'md') +
        '<button class="composer__trigger" id="composerTrigger" type="button">بماذا تفكر، ' + esc(firstName(me.name)) + '؟</button></div>' +
        '<div class="composer__actions">' +
        '<button class="composer-action composer-action--photo" id="composerPhoto" type="button">' + ic('image') + '<span>صورة</span></button>' +
        '<button class="composer-action composer-action--video" id="composerVideo" type="button">' + ic('video') + '<span>فيديو</span></button>' +
        '</div></section>';
    }
    var filters = [['latest', 'الأحدث'], ['popular', 'الأكثر تفاعلاً'], ['media', 'وسائط']];
    return '<section class="view view--home">' +
      '<header class="view-head"><div><h1>الرئيسية</h1><p>آخر ما يشاركه المجتمع</p></div>' +
      '<div class="chip-row" role="group" aria-label="ترتيب المنشورات">' +
      filters.map(function (f) {
        return '<button class="chip' + (state.homeFilter === f[0] ? ' is-active' : '') + '" type="button" data-home-filter="' + f[0] + '">' + f[1] + '</button>';
      }).join('') +
      '</div></header>' + hero + composer + '<div id="postsRegion"></div></section>';
  }

  function getTrendTags() {
    var map = new Map();
    state.posts.forEach(function (p) {
      extractTags(p.body).forEach(function (tag) {
        var key = tag.toLowerCase();
        if (!map.has(key)) map.set(key, { tag: tag, count: 0 });
        map.get(key).count++;
      });
    });
    return Array.from(map.values()).sort(function (a, b) {
      return b.count - a.count || a.tag.localeCompare(b.tag, 'ar');
    }).slice(0, 10);
  }

  function viewExplore() {
    var tags = getTrendTags();
    var tagBlock = '';
    if (tags.length) {
      tagBlock = '<div class="section-block"><h2 class="section-title">وسوم رائجة</h2><div class="tag-cloud">' +
        tags.map(function (t) {
          var on = state.exploreTag && state.exploreTag.toLowerCase() === t.tag.toLowerCase();
          return '<button class="chip' + (on ? ' is-active' : '') + '" type="button" data-tag="' + esc(t.tag) + '">#' + esc(t.tag) + ' <span style="opacity:.65">(' + t.count + ')</span></button>';
        }).join('') + '</div></div>';
    }
    return '<section class="view view--explore">' +
      '<header class="view-head"><div><h1>استكشاف</h1><p>الأكثر تفاعلاً ووسوماً رائجة على المنصة</p></div></header>' +
      tagBlock + '<div id="postsRegion"></div></section>';
  }

  function viewSaved() {
    return '<section class="view view--saved">' +
      '<header class="view-head"><div><h1>المحفوظات</h1><p>المنشورات التي احتفظت بها للرجوع إليها لاحقاً</p></div></header>' +
      '<div id="postsRegion"></div></section>';
  }

  function viewNotifications() {
    var activity = buildActivity();
    var me = Store.getUser();
    var seen = Number(LS.get(KEYS.seen, 0)) || 0;
    var unread = activity.filter(function (i) { return i.time > seen && (!me || i.actorId !== me.id); }).length;

    var list = '';
    if (activity.length) {
      list = '<div class="notif-list">' + activity.map(function (item) {
        var isUnread = item.time > seen && (!me || item.actorId !== me.id);
        var ico = item.type === 'post' ? 'file' : 'comment';
        return '<button class="notif-item' + (isUnread ? '' : ' is-read') + '" type="button" data-notif-post="' + esc(item.postId) + '" data-notif-type="' + item.type + '">' +
          '<span class="notif-item__ico notif-item__ico--' + item.type + '">' + ic(ico) + '</span>' +
          '<span class="notif-item__body"><span class="notif-item__text">' + item.text + '</span>' +
          (item.excerpt ? '<span class="notif-item__time">«' + esc(item.excerpt) + '»</span>' : '') +
          '<span class="notif-item__time">' + timeAgo(item.time) + '</span></span>' +
          '<span class="notif-item__dot" aria-hidden="true"></span></button>';
      }).join('') + '</div>';
    } else {
      list = emptyState('bell', 'لا توجد إشعارات بعد', 'عندما ينشر الأعضاء أو يعلّقون ستظهر آخر النشاطات هنا.', '');
    }

    return '<section class="view view--notifications">' +
      '<header class="view-head"><div><h1>الإشعارات</h1><p>آخر النشاطات على المنصة</p></div>' +
      (unread ? '<button class="btn btn-ghost btn-sm" id="markAllRead" type="button">' + ic('check') + ' تحديد الكل كمقروء</button>' : '') +
      '</header>' + list + '</section>';
  }

  function getProfileTarget() {
    var me = Store.getUser();
    if (!state.param) return me ? Object.assign({}, me, { isSelf: true }) : { guest: true };
    if (me && state.param === me.id) return Object.assign({}, me, { isSelf: true });
    var p = profileOf(state.param);
    if (!p) return { missing: true };
    return Object.assign({}, p, { isSelf: false });
  }

  function viewProfile() {
    var me = Store.getUser();
    var target = getProfileTarget();
    var head = '<header class="view-head"><div><h1>الملف الشخصي</h1><p>نبذة عن العضو ومنشوراته</p></div></header>';

    if (target.guest) {
      return '<section class="view view--profile">' + head + emptyState('user', 'أنت تتصفح كزائر',
        'سجّل الدخول أو أنشئ حساباً جديداً لعرض ملفك الشخصي وإدارة منشوراتك.',
        '<div class="profile-actions"><button class="btn btn-primary" type="button" data-open-auth="signin">تسجيل الدخول</button>' +
        '<button class="btn btn-ghost" type="button" data-open-auth="signup">إنشاء حساب</button></div>') + '</section>';
    }
    if (target.missing) {
      return '<section class="view view--profile">' + head + emptyState('user', 'العضو غير موجود',
        'ربما تم حذف هذا الحساب أو أن الرابط غير صحيح.',
        '<a class="btn btn-ghost" href="#/explore">' + ic('compass') + ' استكشاف المنشورات</a>') + '</section>';
    }

    var posts = state.posts.filter(function (p) { return p.author_id === target.id; });
    var likesReceived = posts.reduce(function (sum, p) { return sum + (p.likes || []).length; }, 0);
    var commentsReceived = posts.reduce(function (sum, p) { return sum + (p.comments || []).length; }, 0);
    var savedCount = target.isSelf ? getSavedIds().filter(function (id) { return state.posts.some(function (p) { return p.id === id; }); }).length : 0;

    var stats =
      '<div class="profile-stat"><strong>' + fmtNum(posts.length) + '</strong><span>منشور</span></div>' +
      '<div class="profile-stat"><strong>' + fmtNum(likesReceived) + '</strong><span>إعجاب مستلم</span></div>' +
      '<div class="profile-stat"><strong>' + fmtNum(commentsReceived) + '</strong><span>تعليق</span></div>' +
      (target.isSelf ? '<div class="profile-stat"><strong>' + fmtNum(savedCount) + '</strong><span>محفوظ</span></div>' : '');

    var actions = target.isSelf
      ? '<a class="btn btn-ghost" href="#/settings">' + ic('edit') + ' تعديل الملف</a>'
      : '<a class="btn btn-ghost" href="' + (me ? '#/profile' : '#/explore') + '">' + ic(me ? 'user' : 'compass') + (me ? ' ملفي الشخصي' : ' استكشاف المنشورات') + '</a>';

    var admin = isAdminRole(target);
    var bio = target.bio ? esc(target.bio) : 'لم تُضف نبذة بعد.';
    var joined = target.created_at ? '<span class="profile-joined">' + ic('calendar') + ' انضم في ' + fullDate(target.created_at) + '</span>' : '';

    return '<section class="view view--profile">' + head +
      '<div class="profile-card">' +
      '<div class="profile-cover"><svg viewBox="0 0 600 128" preserveAspectRatio="none" aria-hidden="true">' +
      '<g fill="none" stroke="currentColor" stroke-width="1.2" opacity=".18"><circle cx="540" cy="8" r="98"/><circle cx="540" cy="8" r="58"/>' +
      '<circle cx="80" cy="140" r="74"/><path d="M240 128C300 60 380 40 600 40"/></g></svg></div>' +
      '<div class="profile-body"><div class="profile-top">' + avatarHtml(target.name, 'xl') +
      '<div class="profile-identity"><div class="profile-name-row"><span class="profile-name">' + esc(target.name) + '</span>' +
      (admin ? '<span class="role-pill">' + ic('shield') + ' إدارة</span>' : '') + '</div>' +
      '<div class="profile-handle">@' + esc(target.username || '') + '</div></div>' +
      '<div class="profile-actions">' + actions + '</div></div>' +
      '<p class="profile-bio">' + bio + '</p>' + joined +
      '<div class="profile-stats">' + stats + '</div></div></div>' +
      '<div class="profile-subhead"><h2>' + (target.isSelf ? 'منشوراتي' : 'منشورات ' + esc(firstName(target.name))) + '</h2><span>' + fmtNum(posts.length) + '</span></div>' +
      '<div id="postsRegion"></div></section>';
  }

  function viewSettings() {
    var me = Store.getUser();
    var mode = Store.mode || 'local';
    var cloud = mode === 'cloud';
    var server = mode === 'server';
    var live = cloud || server;
    var themeOpts = [
      ['light', 'فاتح', 'واجهة مضيئة ومريحة نهاراً', 'light'],
      ['dark', 'داكن', 'ألوان هادئة للاستخدام الليلي', 'dark'],
      ['system', 'حسب النظام', 'يتبع إعداد جهازك تلقائياً', 'system']
    ];

    var profileCard;
    if (me) {
      profileCard =
        '<section class="settings-card"><div class="settings-card__head"><h2>الملف الشخصي</h2><p>تظهر هذه البيانات للأعضاء مع منشوراتك وتعليقاتك.</p></div>' +
        '<form id="settingsProfileForm" novalidate>' +
        '<div class="field"><label for="settingsName">الاسم الظاهر</label><input id="settingsName" type="text" maxlength="40" value="' + esc(me.name) + '" autocomplete="name"></div>' +
        '<div class="field"><label for="settingsBio">نبذة شخصية</label><textarea id="settingsBio" rows="3" maxlength="160" placeholder="اكتب نبذة قصيرة عنك...">' + esc(me.bio || '') + '</textarea>' +
        '<div class="field-foot"><span>تظهر في صفحتك الشخصية</span><span id="settingsBioCounter">' + String((me.bio || '').length) + ' / 160</span></div></div>' +
        '<div class="form-msg" id="settingsMsg" role="alert"></div>' +
        '<div class="settings-actions"><button class="btn btn-primary" id="settingsSave" type="submit">' + ic('check') + ' حفظ التغييرات</button></div>' +
        '</form></section>';
    } else {
      profileCard =
        '<section class="settings-card"><div class="settings-card__head"><h2>الملف الشخصي</h2><p>سجّل الدخول لتعديل اسمك الظاهر ونبذتك الشخصية.</p></div>' +
        '<div class="settings-actions"><button class="btn btn-primary" type="button" data-open-auth="signin">تسجيل الدخول</button>' +
        '<button class="btn btn-ghost" type="button" data-open-auth="signup">إنشاء حساب</button></div></section>';
    }

    var themeCard =
      '<section class="settings-card"><div class="settings-card__head"><h2>المظهر</h2><p>اختر الوضع المناسب لك؛ يُحفظ الاختيار على هذا الجهاز.</p></div>' +
      '<div class="theme-grid" role="group" aria-label="اختيار المظهر">' +
      themeOpts.map(function (o) {
        var on = state.themePref === o[0];
        return '<button class="theme-option' + (on ? ' is-active' : '') + '" type="button" data-theme-choice="' + o[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
          '<span class="theme-swatch theme-swatch--' + o[3] + '"><span></span><span></span></span>' +
          '<strong>' + o[1] + '</strong><span>' + o[2] + '</span></button>';
      }).join('') + '</div></section>';

    var accountCard;
    if (me) {
      accountCard =
        '<section class="settings-card"><div class="settings-card__head"><h2>الحساب</h2><p>معلومات الحساب الحالي.</p></div>' +
        '<div class="settings-row"><div><div class="settings-row__label">اسم المستخدم</div><div class="settings-row__hint">يُستخدم لتسجيل الدخول ولا يمكن تغييره</div></div><span class="settings-row__value">@' + esc(me.username || '') + '</span></div>' +
        '<div class="settings-row"><div><div class="settings-row__label">نوع الحساب</div></div><span class="soft-badge' + (isAdminRole(me) ? ' soft-badge--admin' : '') + '">' + (isAdminRole(me) ? 'إدارة' : 'عضو') + '</span></div>' +
        (me.created_at ? '<div class="settings-row"><div><div class="settings-row__label">تاريخ الانضمام</div></div><span class="settings-row__value">' + fullDate(me.created_at) + '</span></div>' : '') +
        '<div class="settings-actions"><button class="btn btn-ghost" id="settingsLogout" type="button">' + ic('logout') + ' تسجيل الخروج</button></div></section>';
    } else {
      accountCard =
        '<section class="settings-card"><div class="settings-card__head"><h2>الحساب</h2><p>أنت تتصفح المنصة كزائر حالياً.</p></div>' +
        '<p style="font-size:13px;color:var(--ink-2)">أنشئ حساباً للتفاعل مع المنشورات، التعليق، والمشاركة في الدردشة العامة.</p></section>';
    }

    var dataCard =
      '<section class="settings-card"><div class="settings-card__head"><h2>البيانات والاتصال</h2>' +
      '<p>' + (cloud
        ? 'المنصة متصلة بقاعدة بيانات سحابية، وكل الزوار يرون نفس المحتوى في الوقت نفسه.'
        : server
          ? 'المنصة متصلة بسيرفر ميدياشير وقاعدة بيانات SQLite، والتحديثات تصل لجميع المتصلين لحظياً.'
          : 'المنصة تعمل حالياً في الوضع التجريبي المحلي، والبيانات محفوظة على هذا الجهاز فقط.') + '</p></div>' +
      '<div class="settings-row"><div><div class="settings-row__label">حالة الاتصال</div><div class="settings-row__hint">' +
      (cloud ? 'Supabase Cloud متصل' : server ? 'سيرفر ميدياشير + SQLite' : 'تخزين محلي في المتصفح') + '</div></div>' +
      '<span class="mode-pill' + (live ? ' is-live' : '') + '" style="margin:0"><span class="mode-pill__dot"></span>' +
      (server ? 'سيرفر' : cloud ? 'متصل' : 'تجريبي') + '</span></div>' +
      (server ? '<div class="settings-row"><div><div class="settings-row__label">عنوان السيرفر</div><div class="settings-row__hint">الواجهة والـ API من نفس المصدر</div></div><span class="settings-row__value" dir="ltr">' + esc(location.origin) + '</span></div>' : '') +
      '<div class="settings-actions">' +
      (server ? '' : '<button class="btn btn-ghost" id="settingsConnect" type="button">' + ic('globe') + (live ? ' إعدادات الاتصال' : ' ربط قاعدة البيانات') + '</button>') +
      '<button class="btn btn-ghost" id="settingsExport" type="button">' + ic('download') + ' تصدير نسخة من البيانات</button>' +
      (!live ? '<button class="btn btn-ghost" id="settingsClear" type="button" style="color:var(--danger)">' + ic('trash') + ' مسح البيانات المحلية</button>' : '') +
      '</div></section>';

    return '<section class="view view--settings">' +
      '<header class="view-head"><div><h1>الإعدادات</h1><p>تحكم في ملفك الشخصي ومظهر المنصة واتصال البيانات</p></div></header>' +
      '<div class="settings-stack">' + profileCard + themeCard + accountCard + dataCard + '</div></section>';
  }

  function emptyState(icon, title, text, actionsHtml) {
    return '<div class="empty-state"><span class="empty-state__ico">' + ic(icon) + '</span><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' + (actionsHtml || '') + '</div>';
  }

  /* ------------------------- المنشورات ------------------------- */
  function extractTags(text) {
    var out = [];
    var re = /#([\p{L}\p{N}_]+)/gu;
    var m;
    while ((m = re.exec(String(text || '')))) out.push(m[1]);
    return out;
  }

  function formatBody(text) {
    var html = esc(text || '');
    html = html.replace(/https?:\/\/[^\s<]+/g, function (url) {
      return '<a href="' + url + '" target="_blank" rel="noopener nofollow">' + url + '</a>';
    });
    html = html.replace(/(^|[\s(])#([\p{L}\p{N}_]+)/gu, function (m, pre, tag) {
      return pre + '<button class="inline-tag" type="button" data-tag="' + esc(tag) + '">#' + esc(tag) + '</button>';
    });
    return html;
  }

  function engagement(p) {
    return (p.likes || []).length * 2 + (p.comments || []).length * 3;
  }

  function postMatchesSearch(p, q) {
    if (!q) return true;
    var pr = profileOf(p.author_id);
    var hay = [p.body || '', p.author_name || '', pr ? pr.username : ''].join(' ').toLowerCase();
    return q.split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; });
  }

  function getVisiblePosts() {
    var q = state.search.trim().toLowerCase();
    var list = state.posts.filter(function (p) { return postMatchesSearch(p, q); });

    if (state.view === 'explore') {
      if (state.exploreTag) {
        var tag = state.exploreTag.toLowerCase();
        list = list.filter(function (p) {
          return extractTags(p.body).some(function (t) { return t.toLowerCase() === tag; });
        });
      }
      list.sort(function (a, b) { return engagement(b) - engagement(a) || b.created_at - a.created_at; });
    } else if (state.view === 'saved') {
      if (!Store.getUser()) return [];
      var ids = getSavedIds();
      list = list.filter(function (p) { return ids.indexOf(p.id) >= 0; });
      list.sort(function (a, b) { return b.created_at - a.created_at; });
    } else if (state.view === 'profile') {
      var t = getProfileTarget();
      if (!t || t.guest || t.missing) return [];
      list = list.filter(function (p) { return p.author_id === t.id; });
      list.sort(function (a, b) { return b.created_at - a.created_at; });
    } else {
      if (state.homeFilter === 'popular') {
        list.sort(function (a, b) { return engagement(b) - engagement(a) || b.created_at - a.created_at; });
      } else if (state.homeFilter === 'media') {
        list = list.filter(function (p) { return !!p.media_url; });
        list.sort(function (a, b) { return b.created_at - a.created_at; });
      } else {
        list.sort(function (a, b) { return b.created_at - a.created_at; });
      }
    }
    return list;
  }

  function renderComment(c) {
    var me = Store.getUser();
    var canDel = isAdminRole(me) || (me && me.id === c.author_id);
    return '<div class="comment" data-cid="' + esc(c.id) + '">' + avatarHtml(c.author_name, 'xs') +
      '<div class="comment__content"><div class="comment__bubble">' +
      '<div class="comment__head"><span class="comment__name">' + esc(c.author_name) + '</span>' +
      (isAdminAuthor(c.author_id) ? '<span class="verified" title="حساب الإدارة">' + ic('check') + '</span>' : '') + '</div>' +
      '<p class="comment__text">' + esc(c.body) + '</p></div>' +
      '<div class="comment__meta"><span>' + timeAgo(c.created_at) + '</span>' +
      (canDel ? '<button class="comment-del" type="button" data-del-comment="' + esc(c.id) + '">حذف</button>' : '') +
      '</div></div></div>';
  }

  function renderPostCard(post) {
    var me = Store.getUser();
    var likes = post.likes || [];
    var comments = post.comments || [];
    var liked = !!me && likes.indexOf(me.id) >= 0;
    var saved = !!me && getSavedIds().indexOf(post.id) >= 0;
    var open = !!state.openComments[post.id];
    var canDelete = isAdminRole(me);
    var adminAuthor = isAdminAuthor(post.author_id);

    var mediaHtml = '';
    if (post.media_url) {
      if (post.media_type === 'video') {
        mediaHtml = '<div class="post-media"><video controls preload="metadata" playsinline src="' + esc(post.media_url) + '"></video></div>';
      } else {
        mediaHtml = '<div class="post-media post-media--image" data-image="' + esc(post.media_url) + '" role="button" tabindex="0" aria-label="عرض الصورة بالحجم الكامل">' +
          '<img src="' + esc(post.media_url) + '" alt="مرفق المنشور" loading="lazy"></div>';
      }
    }

    var commentsHtml = comments.length
      ? comments.map(renderComment).join('')
      : '<p class="comments-empty">لا توجد تعليقات بعد. ابدأ النقاش.</p>';

    var commentForm = me
      ? '<form class="comment-form" data-comment-form>' + avatarHtml(me.name, 'xs') +
        '<input class="comment-field" type="text" maxlength="500" placeholder="اكتب تعليقاً..." aria-label="تعليق" value="' + esc(state.drafts[post.id] || '') + '">' +
        '<button class="comment-submit" type="submit">' + ic('send') + '<span>نشر</span></button></form>'
      : '<button class="btn btn-ghost btn-sm comment-login" type="button" data-comment-login>' + ic('user') + ' سجّل الدخول للتعليق</button>';

    return '<article class="post-card" data-post-id="' + esc(post.id) + '">' +
      '<header class="post-head">' + avatarHtml(post.author_name, 'md') +
      '<div class="post-meta"><div class="post-author-line"><span class="post-author">' + esc(post.author_name) + '</span>' +
      (adminAuthor ? '<span class="verified" title="حساب الإدارة">' + ic('check') + '</span>' : '') + '</div>' +
      '<div class="post-sub"><span>' + timeAgo(post.created_at) + '</span><span aria-hidden="true">·</span>' + ic('globe', '') + '</div></div>' +
      '<div class="post-menu-wrap"><button class="icon-btn icon-btn--sm post-menu-btn" type="button" aria-label="خيارات المنشور" aria-haspopup="menu" aria-expanded="false">' + ic('more') + '</button>' +
      '<div class="menu-pop" role="menu">' +
      '<button class="menu-item" type="button" data-menu-copy role="menuitem">' + ic('link') + ' نسخ رابط المنصة</button>' +
      (canDelete ? '<button class="menu-item menu-item--danger" type="button" data-menu-delete role="menuitem">' + ic('trash') + ' حذف المنشور</button>' : '') +
      '</div></div></header>' +
      (post.body ? '<div class="post-body">' + formatBody(post.body) + '</div>' : '') +
      mediaHtml +
      '<div class="post-stats">' +
      '<span class="stat-group stat-group--likes">' + (likes.length ? ic('heart') + ' ' + fmtNum(likes.length) + ' إعجاب' : 'كن أول من يعجب به') + '</span>' +
      '<button class="stat-btn" type="button" data-comment-toggle>' + (comments.length ? fmtNum(comments.length) + ' تعليق' : 'إضافة تعليق') + '</button>' +
      '</div>' +
      '<div class="post-actions">' +
      '<button class="action-btn like-btn' + (liked ? ' is-liked' : '') + '" type="button" aria-pressed="' + (liked ? 'true' : 'false') + '">' + ic('heart') + '<span>أعجبني</span></button>' +
      '<button class="action-btn comment-btn' + (open ? ' is-open' : '') + '" type="button" aria-expanded="' + (open ? 'true' : 'false') + '">' + ic('comment') + '<span>تعليق</span></button>' +
      '<button class="action-btn bookmark-btn' + (saved ? ' is-saved' : '') + '" type="button" aria-pressed="' + (saved ? 'true' : 'false') + '">' + ic('bookmark') + '<span>' + (saved ? 'محفوظ' : 'حفظ') + '</span></button>' +
      '<button class="action-btn share-btn" type="button">' + ic('share') + '<span>مشاركة</span></button>' +
      '</div>' +
      '<section class="comments' + (open ? ' is-open' : '') + '" aria-label="التعليقات">' +
      '<div class="comment-list">' + commentsHtml + '</div>' + commentForm + '</section>' +
      '</article>';
  }

  function emptyStateForView() {
    if (state.search.trim()) {
      return emptyState('search', 'لا توجد نتائج مطابقة', 'لم نعثر على منشورات تطابق بحثك. جرّب كلمات أقل أو مختلفة.', '');
    }
    if (state.view === 'explore' && state.exploreTag) {
      return emptyState('compass', 'لا توجد منشورات بهذا الوسم', 'جرّب وسماً آخر أو استعرض جميع المنشورات.', '');
    }
    if (state.view === 'saved') {
      if (!Store.getUser()) {
        return emptyState('bookmark', 'احفظ ما يعجبك', 'سجّل الدخول لتتمكن من حفظ المنشورات والرجوع إليها لاحقاً.',
          '<button class="btn btn-primary" type="button" data-open-auth="signin">تسجيل الدخول</button>');
      }
      return emptyState('bookmark', 'لا توجد منشورات محفوظة', 'اضغط أيقونة الحفظ على أي منشور ليظهر هنا.',
        '<a class="btn btn-ghost" href="#/explore">' + ic('compass') + ' استكشاف المنشورات</a>');
    }
    if (state.view === 'profile') {
      var t = getProfileTarget();
      if (t && t.isSelf) {
        return emptyState('file', 'لم تنشر شيئاً بعد', 'عندما تنشر منشوراً جديداً سيظهر هنا.',
          isAdminRole(Store.getUser()) ? '<button class="btn btn-primary" type="button" data-open-composer>' + ic('plus') + ' إنشاء منشور</button>' : '');
      }
      return emptyState('file', 'لا توجد منشورات', 'لم ينشر هذا العضو أي منشور حتى الآن.', '');
    }
    if (state.view === 'home' && isAdminRole(Store.getUser())) {
      return emptyState('file', 'لا توجد منشورات بعد', 'ابدأ بمشاركة أول منشور على المنصة.',
        '<button class="btn btn-primary" type="button" data-open-composer>' + ic('plus') + ' إنشاء منشور</button>');
    }
    return emptyState('file', 'لا توجد منشورات بعد', 'ستظهر المنشورات هنا بمجرد نشرها.', '');
  }

  function renderPostsListHtml() {
    var list = getVisiblePosts();
    var q = state.search.trim();
    var top = '';
    if (q) {
      top += '<div class="result-bar">نتائج البحث عن <strong>«' + esc(q) + '»</strong> — ' +
        (list.length ? fmtNum(list.length) + ' منشور' : 'لا توجد نتائج') +
        '<button class="link-btn" type="button" data-clear-search>مسح البحث</button></div>';
    }
    if (state.view === 'explore' && state.exploreTag) {
      top += '<div class="result-bar">منشورات الوسم <strong>#' + esc(state.exploreTag) + '</strong>' +
        '<button class="link-btn" type="button" data-clear-tag>إظهار الكل</button></div>';
    }
    if (!list.length) return top + emptyStateForView();
    return top + list.map(renderPostCard).join('');
  }

  function focusPendingPost(region) {
    if (!state.pendingFocusPost) return;
    var targetId = state.pendingFocusPost;
    state.pendingFocusPost = null;
    var card = null;
    $$('.post-card', region).forEach(function (c) { if (c.dataset.postId === targetId) card = c; });
    if (!card) return;
    requestAnimationFrame(function () {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('is-highlight');
      setTimeout(function () { card.classList.remove('is-highlight'); }, 1800);
    });
  }

  function renderPostsRegion() {
    var region = $('#postsRegion');
    if (!region) return;
    region.innerHTML = renderPostsListHtml();
    bindPostList(region);
    focusPendingPost(region);
  }

  function findCard(id) {
    var found = null;
    $$('.post-card').forEach(function (c) { if (c.dataset.postId === id) found = c; });
    return found;
  }

  function bindPostList(region) {
    $$('.post-card', region).forEach(function (card) {
      var id = card.dataset.postId;
      var post = state.posts.filter(function (p) { return p.id === id; })[0];
      if (!post) return;

      var openToggle = function (focusInput) {
        state.openComments[id] = !state.openComments[id];
        renderPostsRegion();
        if (state.openComments[id] && focusInput) {
          setTimeout(function () {
            var c = findCard(id);
            var field = c && c.querySelector('.comment-field');
            if (field) field.focus();
          }, 40);
        }
      };

      var likeBtn = card.querySelector('.like-btn');
      likeBtn.addEventListener('click', function () {
        if (!requireAuth('سجّل الدخول للإعجاب بالمنشور.')) return;
        Store.toggleLike(id).then(function () { return refreshPosts(true); })
          .catch(function (e) { toast(e.message || 'تعذر تنفيذ الإعجاب.'); });
      });

      var commentBtn = card.querySelector('.comment-btn');
      commentBtn.addEventListener('click', function () { openToggle(true); });
      var statToggle = card.querySelector('[data-comment-toggle]');
      if (statToggle) statToggle.addEventListener('click', function () { openToggle(true); });

      var bookmarkBtn = card.querySelector('.bookmark-btn');
      bookmarkBtn.addEventListener('click', function () {
        if (!requireAuth('سجّل الدخول لحفظ المنشورات.')) return;
        var nowSaved = toggleSavedPost(id);
        renderPostsRegion();
        toast(nowSaved ? 'تم حفظ المنشور في المحفوظات.' : 'تمت إزالة المنشور من المحفوظات.');
      });

      var shareBtn = card.querySelector('.share-btn');
      shareBtn.addEventListener('click', function () {
        copyText(location.origin + location.pathname, 'تم نسخ رابط المنصة.');
      });

      var menuBtn = card.querySelector('.post-menu-btn');
      var menu = card.querySelector('.post-menu-wrap .menu-pop');
      menuBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var wasOpen = menu.classList.contains('is-open');
        closePostMenus();
        closeUserMenu();
        if (!wasOpen) { menu.classList.add('is-open'); menuBtn.setAttribute('aria-expanded', 'true'); }
      });
      var copyItem = card.querySelector('[data-menu-copy]');
      if (copyItem) copyItem.addEventListener('click', function () {
        closePostMenus();
        copyText(location.origin + location.pathname, 'تم نسخ رابط المنصة.');
      });
      var delItem = card.querySelector('[data-menu-delete]');
      if (delItem) delItem.addEventListener('click', function () {
        closePostMenus();
        askConfirm({
          title: 'حذف المنشور',
          text: 'سيتم حذف المنشور وجميع الإعجابات والتعليقات المرتبطة به نهائياً.',
          confirmText: 'حذف المنشور', danger: true, icon: 'trash'
        }).then(function (ok) {
          if (!ok) return;
          Store.deletePost(id).then(function () {
            toast('تم حذف المنشور.');
            return refreshPosts(true);
          }).catch(function (e) { toast(e.message || 'تعذر حذف المنشور.'); });
        });
      });

      var media = card.querySelector('.post-media--image');
      if (media) {
        var openMedia = function () { openLightbox(media.dataset.image); };
        media.addEventListener('click', openMedia);
        media.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMedia(); }
        });
      }

      $$('[data-del-comment]', card).forEach(function (btn) {
        btn.addEventListener('click', function () {
          var cid = btn.dataset.delComment;
          askConfirm({ title: 'حذف التعليق', text: 'هل تريد حذف هذا التعليق؟', confirmText: 'حذف', danger: true, icon: 'trash' })
            .then(function (ok) {
              if (!ok) return;
              Store.deleteComment(id, cid).then(function () {
                toast('تم حذف التعليق.');
                return refreshPosts(true);
              }).catch(function (e) { toast(e.message || 'تعذر حذف التعليق.'); });
            });
        });
      });

      var form = card.querySelector('[data-comment-form]');
      if (form) {
        var field = form.querySelector('.comment-field');
        field.addEventListener('input', function () { state.drafts[id] = field.value; });
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var text = field.value.trim();
          if (!text) { field.focus(); return; }
          if (!requireAuth('سجّل الدخول للتعليق.')) return;
          var btn = form.querySelector('.comment-submit');
          btn.disabled = true;
          Store.addComment(id, text).then(function () {
            state.drafts[id] = '';
            state.openComments[id] = true;
            toast('تم إضافة التعليق.');
            return refreshPosts(true);
          }).catch(function (err) {
            toast(err.message || 'تعذر إضافة التعليق.');
            btn.disabled = false;
          });
        });
      }

      var loginPrompt = card.querySelector('[data-comment-login]');
      if (loginPrompt) loginPrompt.addEventListener('click', function () { openAuth('signin'); });
    });
  }

  /* ------------------------- ربط أحداث الصفحات ------------------------- */
  function afterRenderView() {
    if ($('#postsRegion')) renderPostsRegion();

    if (state.view === 'home') {
      var trigger = $('#composerTrigger');
      if (trigger) trigger.addEventListener('click', function () { openPostModal('any'); });
      var photo = $('#composerPhoto');
      if (photo) photo.addEventListener('click', function () { openPostModal('image'); });
      var video = $('#composerVideo');
      if (video) video.addEventListener('click', function () { openPostModal('video'); });
      $$('[data-home-filter]').forEach(function (b) {
        b.addEventListener('click', function () { state.homeFilter = b.dataset.homeFilter; renderView(); });
      });
    }

    if (state.view === 'notifications') {
      $$('.notif-item').forEach(function (item) {
        item.addEventListener('click', function () {
          state.pendingFocusPost = item.dataset.notifPost;
          if (item.dataset.notifType === 'comment') state.openComments[item.dataset.notifPost] = true;
          navigate('#/');
        });
      });
      var markAll = $('#markAllRead');
      if (markAll) markAll.addEventListener('click', function () {
        LS.set(KEYS.seen, Date.now());
        updateBadges();
        renderView();
        toast('تم تحديد جميع الإشعارات كمقروءة.');
      });
    }

    if (state.view === 'settings') bindSettingsEvents();
  }

  function bindSettingsEvents() {
    $$('.theme-option').forEach(function (opt) {
      opt.addEventListener('click', function () { setThemePref(opt.dataset.themeChoice); });
    });

    var form = $('#settingsProfileForm');
    if (form) {
      var nameInput = $('#settingsName');
      var bioInput = $('#settingsBio');
      var counter = $('#settingsBioCounter');
      bioInput.addEventListener('input', function () {
        if (counter) counter.textContent = bioInput.value.length + ' / 160';
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = nameInput.value.trim();
        var bio = bioInput.value.trim();
        if (name.length < 2) { setMsg($('#settingsMsg'), 'الاسم الظاهر يجب أن يكون حرفين على الأقل.', 'error'); return; }
        if (name.length > 40) { setMsg($('#settingsMsg'), 'الاسم الظاهر يجب ألا يتجاوز 40 حرفاً.', 'error'); return; }
        var btn = $('#settingsSave');
        setLoading(btn, true, 'جاري الحفظ');
        setMsg($('#settingsMsg'), '', '');
        Store.updateProfile({ name: name, bio: bio }).then(function () {
          setLoading(btn, false, ic('check') + ' حفظ التغييرات');
          setMsg($('#settingsMsg'), 'تم حفظ التغييرات بنجاح.', 'success');
          toast('تم تحديث الملف الشخصي.');
          updateChrome();
          refreshProfiles();
        }).catch(function (err) {
          setLoading(btn, false, ic('check') + ' حفظ التغييرات');
          setMsg($('#settingsMsg'), err.message || 'تعذر حفظ التغييرات.', 'error');
        });
      });
    }

    var logoutBtn = $('#settingsLogout');
    if (logoutBtn) logoutBtn.addEventListener('click', function () { doLogout(); });

    var connectBtn = $('#settingsConnect');
    if (connectBtn) connectBtn.addEventListener('click', openSetup);
    var exportBtn = $('#settingsExport');
    if (exportBtn) exportBtn.addEventListener('click', exportData);
    var clearBtn = $('#settingsClear');
    if (clearBtn) clearBtn.addEventListener('click', clearLocalData);
  }

  function exportData() {
    var me = Store.getUser();
    var data = {
      exported_at: new Date().toISOString(),
      mode: Store.mode || 'local',
      profile: me ? { name: me.name, username: me.username, role: me.role, bio: me.bio || '' } : null,
      posts: state.posts,
      messages: state.messages
    };
    try {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'mediashare-export-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      toast('تم تجهيز نسخة البيانات للتنزيل.');
    } catch (e) {
      toast('تعذر تجهيز نسخة البيانات.');
    }
  }

  function clearLocalData() {
    askConfirm({
      title: 'مسح البيانات المحلية',
      text: 'سيتم حذف جميع المنشورات والرسائل والحسابات المحفوظة على هذا المتصفح. لا يمكن التراجع عن هذا الإجراء.',
      confirmText: 'مسح البيانات', danger: true, icon: 'trash'
    }).then(function (ok) {
      if (!ok) return;
      try {
        Object.keys(localStorage).forEach(function (key) {
          if (key.indexOf('ms2_') === 0 && key !== KEYS.themePref && key !== KEYS.cfg) localStorage.removeItem(key);
        });
      } catch (e) {}
      toast('تم مسح البيانات المحلية.');
      setTimeout(function () { location.reload(); }, 700);
    });
  }

  function refreshPosts(force) {
    return Store.listPosts().then(function (posts) {
      state.posts = posts;
      var me = Store.getUser();
      var sig = posts.map(function (p) {
        return p.id + ':' + (p.likes || []).length + ':' + (p.comments || []).map(function (c) { return c.id + ':' + c.body; }).join(',');
      }).join('|') + '#' + (me ? me.id + '/' + me.role + '/' + me.name : 'guest');
      if (force || sig !== lastPostsSig) {
        lastPostsSig = sig;
        if (state.view === 'explore' || state.view === 'notifications' || state.view === 'profile') {
          renderView();
        } else if ($('#postsRegion')) {
          renderPostsRegion();
        }
        renderTrends();
        renderAboutStats();
        updateBadges();
      }
    }).catch(function (e) { console.error('refreshPosts', e); });
  }

  function refreshProfiles() {
    return Store.listProfiles().then(function (list) {
      var me = Store.getUser();
      if (me && !list.some(function (p) { return p.id === me.id; })) list = list.concat([me]);
      var prevTarget = state.param ? profileOf(state.param) : null;
      state.profiles = list;
      var sig = list.map(function (p) {
        return p.id + ':' + p.name + ':' + p.role + ':' + (p.bio || '') + ':' + p.username;
      }).join('|');
      if (sig !== lastProfilesSig) {
        lastProfilesSig = sig;
        renderContacts();
        if (state.view === 'profile' && state.param) {
          var nextTarget = profileOf(state.param);
          if (!prevTarget || !nextTarget || prevTarget.name !== nextTarget.name ||
              (prevTarget.bio || '') !== (nextTarget.bio || '') ||
              prevTarget.role !== nextTarget.role || prevTarget.username !== nextTarget.username) {
            renderView();
          }
        }
        renderAboutStats();
        updateBadges();
      }
    }).catch(function (e) { console.error('refreshProfiles', e); });
  }

  function renderContacts() {
    var box = $('#contactsList');
    if (!box) return;
    var list = state.profiles.slice().sort(function (a, b) {
      return (b.role === 'admin' ? 1 : 0) - (a.role === 'admin' ? 1 : 0) || (a.created_at || 0) - (b.created_at || 0);
    }).slice(0, 8);
    var count = $('#membersCount');
    if (count) count.textContent = String(state.profiles.length);
    if (!list.length) {
      box.innerHTML = '<p class="aside-empty">لا يوجد أعضاء بعد. ستظهر أسماء الأعضاء هنا بعد التسجيل.</p>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      return '<button class="member" type="button" data-uid="' + esc(p.id) + '">' + avatarHtml(p.name, 'sm') +
        '<span class="member__meta"><span class="member__name">' + esc(p.name) +
        (p.role === 'admin' ? ' <span class="verified" title="حساب الإدارة">' + ic('check') + '</span>' : '') +
        '</span><span class="member__handle">@' + esc(p.username || '') + '</span></span></button>';
    }).join('');
  }

  function renderTrends() {
    var box = $('#trendsList');
    if (!box) return;
    var tags = getTrendTags().slice(0, 6);
    if (!tags.length) {
      box.innerHTML = '<p class="aside-empty">ستظهر الوسوم الرائجة هنا بعد نشر منشورات تحتوي على #وسوم.</p>';
      return;
    }
    box.innerHTML = tags.map(function (t, i) {
      return '<button class="trend" type="button" data-trend-tag="' + esc(t.tag) + '">' +
        '<span class="trend__rank">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="trend__body"><strong>#' + esc(t.tag) + '</strong><span>' + t.count + (t.count === 1 ? ' منشور' : ' منشورات') + '</span></span></button>';
    }).join('');
  }

  function renderAboutStats() {
    if ($('#statPosts')) $('#statPosts').textContent = fmtNum(state.posts.length);
    if ($('#statMembers')) $('#statMembers').textContent = fmtNum(state.profiles.length);
  }

  function renderView() {
    var root = $('#viewRoot');
    if (!root) return;
    var html;
    if (state.view === 'explore') html = viewExplore();
    else if (state.view === 'saved') html = viewSaved();
    else if (state.view === 'notifications') html = viewNotifications();
    else if (state.view === 'profile') html = viewProfile();
    else if (state.view === 'settings') html = viewSettings();
    else html = viewHome();
    root.innerHTML = html;
    afterRenderView();
    updateNavActive();
  }

  /* ============================================================
     الجزء الثاني: النوافذ، الحساب، الدردشة، لوحة التحكم، والتشغيل
     ============================================================ */

  var MODALS = ['#authModal', '#postModal', '#setupModal', '#adminModal', '#confirmModal'];
  var lastAuthId = null;
  var postSubmitIdle = '';

  /* ------------------------- أدوات النوافذ ------------------------- */
  function anyModalOpen() {
    return MODALS.some(function (sel) {
      var el = $(sel);
      return el && el.classList.contains('open');
    });
  }

  function openModal(sel) {
    var el = $(sel);
    if (!el || el.classList.contains('open')) return;
    lastFocused = document.activeElement;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    var auto = el.querySelector('[data-autofocus]');
    if (auto) setTimeout(function () { try { auto.focus(); } catch (e) {} }, 60);
  }

  function closeModal(sel) {
    var el = $(sel);
    if (!el || !el.classList.contains('open')) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    if (!anyModalOpen()) document.body.classList.remove('modal-open');
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus(); } catch (e) {}
    }
    lastFocused = null;
  }

  /* ------------------------- تأكيد الإجراءات ------------------------- */
  function askConfirm(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      confirmResolve = resolve;
      $('#confirmTitle').textContent = opts.title || 'تأكيد الإجراء';
      $('#confirmText').textContent = opts.text || '';
      var okBtn = $('#confirmOk');
      okBtn.textContent = opts.confirmText || 'تأكيد';
      okBtn.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      var ico = $('#confirmIcon');
      ico.className = 'confirm-icon' + (opts.danger ? ' confirm-icon--danger' : '');
      ico.innerHTML = ic(opts.icon || 'info');
      openModal('#confirmModal');
      setTimeout(function () {
        var c = $('#confirmCancel');
        if (c) { try { c.focus(); } catch (e) {} }
      }, 60);
    });
  }

  function resolveConfirm(ok) {
    if (!confirmResolve) return;
    var fn = confirmResolve;
    confirmResolve = null;
    closeModal('#confirmModal');
    fn(ok);
  }

  /* ------------------------- تسجيل الدخول / الحساب ------------------------- */
  function setAuthMode(mode) {
    state.authMode = mode === 'signup' ? 'signup' : 'signin';
    var signup = state.authMode === 'signup';
    $$('.segmented__btn').forEach(function (b) {
      var on = b.dataset.authMode === state.authMode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if ($('#authNameField')) $('#authNameField').hidden = !signup;
    if ($('#authTitle')) $('#authTitle').textContent = signup ? 'إنشاء حساب جديد' : 'مرحباً بعودتك';
    if ($('#authSub')) $('#authSub').textContent = signup
      ? 'انضم إلى مجتمع ميدياشير في خطوة واحدة'
      : 'سجّل الدخول لمتابعة مجتمع ميدياشير';
    if ($('#authSubmit')) $('#authSubmit').textContent = signup ? 'إنشاء الحساب' : 'تسجيل الدخول';
    if ($('#authPass')) $('#authPass').setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
    setMsg($('#authMsg'), '', '');
  }

  function openAuth(mode) {
    setAuthMode(mode);
    openModal('#authModal');
    var pass = $('#authPass');
    if (pass) {
      pass.value = '';
      pass.type = 'password';
    }
    var toggle = $('#authPassToggle');
    if (toggle) {
      toggle.innerHTML = ic('eye');
      toggle.setAttribute('aria-label', 'إظهار كلمة المرور');
    }
    setTimeout(function () {
      var u = $('#authUser');
      if (u) { try { u.focus(); } catch (e) {} }
    }, 80);
  }

  function closeAuth() {
    closeModal('#authModal');
    setMsg($('#authMsg'), '', '');
  }

  function submitAuth(e) {
    e.preventDefault();
    var mode = state.authMode;
    var username = $('#authUser').value.trim();
    var password = $('#authPass').value;
    var display = $('#authName').value.trim();
    var msg = $('#authMsg');

    if (!/^[A-Za-z0-9._-]{3,20}$/.test(username)) {
      setMsg(msg, 'اسم المستخدم يجب أن يكون من 3 إلى 20 حرفاً إنجليزياً أو رقماً (يُسمح بـ . _ -).', 'error');
      $('#authUser').focus();
      return;
    }
    if (!password) {
      setMsg(msg, 'أدخل كلمة المرور.', 'error');
      $('#authPass').focus();
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setMsg(msg, 'كلمة المرور يجب ألا تقل عن 6 أحرف.', 'error');
      $('#authPass').focus();
      return;
    }
    if (mode === 'signup' && display.length > 40) {
      setMsg(msg, 'الاسم الظاهر يجب ألا يتجاوز 40 حرفاً.', 'error');
      $('#authName').focus();
      return;
    }

    var label = mode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول';
    var btn = $('#authSubmit');
    btn.disabled = true;
    btn.innerHTML = label + '<span class="spinner"></span>';
    setMsg(msg, '', '');

    var action = mode === 'signup'
      ? Store.signUp(username, password, display)
      : Store.signIn(username, password);

    action.then(function (u) {
      btn.disabled = false;
      btn.textContent = label;
      $('#authForm').reset();
      setMsg(msg, '', '');
      /* بداية عدّاد الإشعارات من لحظة الدخول حتى لا تظهر نشاطات قديمة كغير مقروءة */
      try { LS.set(KEYS.seen, Date.now()); } catch (e) {}
      closeModal('#authModal');
      updateBadges();
      if (state.view === 'notifications') renderView();
      toast(mode === 'signup'
        ? ('تم إنشاء الحساب، أهلاً ' + firstName(u.name) + '!')
        : 'تم تسجيل الدخول بنجاح.');
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = label;
      setMsg(msg, err.message || 'تعذر إكمال العملية.', 'error');
    });
  }

  function doLogout() {
    closeUserMenu();
    Store.signOut().then(function () {
      toast('تم تسجيل الخروج.');
    }).catch(function (e) {
      toast(e.message || 'تعذر تسجيل الخروج.');
    });
  }

  function handleAuthChange(u) {
    var prev = lastAuthId;
    var next = u ? u.id : null;
    lastAuthId = next;
    updateChrome();
    if (prev !== next) {
      state.openComments = {};
      state.drafts = {};
      clearSearch(false);
      renderView();
      refreshProfiles();
      refreshPosts(true);
      refreshMessages(true);
    } else if (u && $('#postsRegion')) {
      renderPostsRegion();
    }
    updateBadges();
  }

  /* ------------------------- إنشاء منشور ------------------------- */
  function formatBytes(n) {
    if (n == null) return '';
    if (n < 1024) return n + ' بايت';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' ك.ب';
    return (n / (1024 * 1024)).toFixed(1) + ' م.ب';
  }

  function resetPostModal() {
    var form = $('#postForm');
    if (form) form.reset();
    pickedFile = null;
    if (previewUrl) {
      try { URL.revokeObjectURL(previewUrl); } catch (e) {}
      previewUrl = null;
    }
    var input = $('#postFile');
    if (input) { input.value = ''; input.accept = 'image/*,video/*'; }
    if ($('#fileName')) $('#fileName').hidden = true;
    if ($('#fileNameText')) $('#fileNameText').textContent = '';
    var pv = $('#uploadPreview');
    if (pv) { pv.hidden = true; pv.innerHTML = ''; }
    if ($('#postCounter')) $('#postCounter').textContent = '0 / 2000';
    setMsg($('#postMsg'), '', '');
    var btn = $('#postSubmit');
    if (btn) { btn.disabled = false; btn.innerHTML = postSubmitIdle; }
  }

  function openPostModal(kind) {
    var me = Store.getUser();
    if (!me) { openAuth('signin'); return; }
    if (!isAdminRole(me)) {
      toast('إنشاء المنشورات متاح لحساب الإدارة فقط.');
      return;
    }
    resetPostModal();
    var accept = 'image/*,video/*';
    if (kind === 'image') accept = 'image/*';
    else if (kind === 'video') accept = 'video/*';
    if ($('#postFile')) $('#postFile').accept = accept;
    openModal('#postModal');
    setTimeout(function () {
      var ta = $('#postText');
      if (ta) { try { ta.focus(); } catch (e) {} }
    }, 80);
  }

  function closePostModal() {
    closeModal('#postModal');
    resetPostModal();
  }

  function handlePostFile(file) {
    if (!file) return;
    var msg = $('#postMsg');
    var type = String(file.type || '');
    if (type.indexOf('image/') !== 0 && type.indexOf('video/') !== 0) {
      setMsg(msg, 'الملف يجب أن يكون صورة أو مقطع فيديو.', 'error');
      return;
    }
    var mode = Store.mode || 'local';
    var limit = mode === 'cloud' ? 50 : (mode === 'server' ? 15 : 2.2);
    if (file.size > limit * 1024 * 1024) {
      setMsg(msg, 'حجم الملف أكبر من ' + limit + ' ميجابايت في ' + (mode === 'cloud' ? 'الوضع السحابي' : mode === 'server' ? 'وضع السيرفر' : 'الوضع المحلي') + '.', 'error');
      return;
    }
    setMsg(msg, '', '');
    pickedFile = file;
    if (previewUrl) {
      try { URL.revokeObjectURL(previewUrl); } catch (e) {}
    }
    previewUrl = URL.createObjectURL(file);
    var chip = $('#fileName');
    if (chip) chip.hidden = false;
    if ($('#fileNameText')) $('#fileNameText').textContent = file.name + ' · ' + formatBytes(file.size);
    var pv = $('#uploadPreview');
    if (pv) {
      pv.hidden = false;
      pv.innerHTML = type.indexOf('video/') === 0
        ? '<video src="' + previewUrl + '" controls playsinline></video>'
        : '<img src="' + previewUrl + '" alt="معاينة الملف">';
    }
  }

  function submitPost(e) {
    e.preventDefault();
    var msg = $('#postMsg');
    var body = $('#postText').value.trim();
    if (!body && !pickedFile) {
      setMsg(msg, 'اكتب نصاً أو أرفق ملفاً قبل النشر.', 'error');
      $('#postText').focus();
      return;
    }
    if (body.length > 2000) {
      setMsg(msg, 'النص أطول من 2000 حرف.', 'error');
      return;
    }
    var btn = $('#postSubmit');
    setLoading(btn, true, 'جاري النشر');
    setMsg(msg, '', '');
    Store.createPost({ body: body, file: pickedFile }).then(function () {
      resetPostModal();
      closeModal('#postModal');
      toast('تم نشر المنشور.');
      if (state.view !== 'home') navigate('#/');
      refreshPosts(true);
    }).catch(function (err) {
      setLoading(btn, false, postSubmitIdle);
      setMsg(msg, err.message || 'تعذر نشر المنشور.', 'error');
    });
  }

  /* ------------------------- إعداد الاتصال ------------------------- */
  function renderSetupCode(url, key) {
    var wrap = $('#setupCodeWrap');
    if (!wrap) return;
    if (!url && !key) { wrap.hidden = true; return; }
    wrap.hidden = false;
    var code = 'window.MS_CONFIG = {\n' +
      '  SITE_NAME: "ميدياشير",\n' +
      '  SUPABASE_URL: ' + JSON.stringify(url) + ',\n' +
      '  SUPABASE_ANON_KEY: ' + JSON.stringify(key) + ',\n' +
      '  ADMIN_USERNAME: "admin"\n' +
      '};';
    $('#setupCode').textContent = code;
  }

  function openSetup() {
    var url = CFG.SUPABASE_URL || '';
    var key = CFG.SUPABASE_ANON_KEY || '';
    $('#setupUrl').value = url;
    $('#setupKey').value = key;
    setMsg($('#setupMsg'), '', '');
    renderSetupCode(url, key);
    openModal('#setupModal');
    setTimeout(function () {
      var f = url ? $('#setupKey') : $('#setupUrl');
      if (f) { try { f.focus(); } catch (e) {} }
    }, 80);
  }

  function closeSetup() {
    closeModal('#setupModal');
    setMsg($('#setupMsg'), '', '');
  }

  function saveSetup() {
    var url = $('#setupUrl').value.trim();
    var key = $('#setupKey').value.trim();
    var msg = $('#setupMsg');
    if (!url && !key) {
      LS.del(KEYS.cfg);
      setMsg(msg, 'تم فصل الاتصال السحابي. جاري إعادة التحميل...', 'success');
      setTimeout(function () { location.reload(); }, 600);
      return;
    }
    if (!/^https?:\/\/.+/i.test(url)) {
      setMsg(msg, 'رابط المشروع (Project URL) يجب أن يبدأ بـ https://', 'error');
      $('#setupUrl').focus();
      return;
    }
    if (key.length < 20) {
      setMsg(msg, 'مفتاح anon public key يبدو غير مكتمل.', 'error');
      $('#setupKey').focus();
      return;
    }
    LS.set(KEYS.cfg, { url: url, key: key });
    renderSetupCode(url, key);
    setMsg(msg, 'تم حفظ الإعدادات. جاري إعادة التحميل للاتصال...', 'success');
    setTimeout(function () { location.reload(); }, 700);
  }

  /* ------------------------- لوحة التحكم ------------------------- */
  function openAdmin(tab) {
    if (!isAdminRole(Store.getUser())) {
      toast('لوحة التحكم متاحة لحساب الإدارة فقط.');
      return;
    }
    state.adminTab = tab || state.adminTab || 'stats';
    renderAdmin();
    openModal('#adminModal');
    setTimeout(function () {
      var c = $('#adminClose');
      if (c) { try { c.focus(); } catch (e) {} }
    }, 80);
  }

  function adminSetupFromModal() {
    closeModal('#adminModal');
    openSetup();
  }

  function renderAdmin() {
    $$('.admin-tab').forEach(function (t) {
      var on = t.dataset.atab === state.adminTab;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var body = $('#adminBody');
    if (!body) return;
    var tab = state.adminTab;

    if (tab === 'stats') {
      body.innerHTML = '<div class="admin-loading">جاري تحميل الإحصائيات...</div>';
      Promise.all([
        Store.listPosts().catch(function () { return []; }),
        Store.listProfiles().catch(function () { return []; }),
        Store.listVisits().catch(function () { return []; }),
        Store.listMessages().catch(function () { return []; })
      ]).then(function (res) {
        if (state.adminTab !== 'stats') return;
        var posts = res[0], profiles = res[1], visits = res[2], messages = res[3];
        var likes = 0, comments = 0;
        posts.forEach(function (p) {
          likes += (p.likes || []).length;
          comments += (p.comments || []).length;
        });
        var mode = Store.mode || 'local';
        var cloud = mode === 'cloud';
        var server = mode === 'server';
        var cards = [
          ['file', posts.length, 'منشور'],
          ['users', profiles.length, 'عضو'],
          ['heart', likes, 'إعجاب'],
          ['comment', comments, 'تعليق'],
          ['send', messages.length, 'رسالة دردشة'],
          ['eye', visits.length, 'زيارة مسجلة']
        ];
        body.innerHTML =
          '<div class="stat-grid">' + cards.map(function (c) {
            return '<div class="stat-card"><span class="stat-card__ico">' + ic(c[0]) + '</span>' +
              '<strong>' + fmtNum(c[1]) + '</strong><span>' + c[2] + '</span></div>';
          }).join('') + '</div>' +
          '<div class="admin-note"><div class="admin-note__grow"><strong>وضع البيانات: ' +
          (server ? 'سيرفر متصل (SQLite)' : cloud ? 'سحابي متصل' : 'تجريبي محلي') + '</strong>' +
          '<div class="admin-row__sub">' + (server
            ? 'السيرفر وقاعدة البيانات يعملان معاً، وكل التغييرات تصل للمتصلين لحظياً.'
            : cloud
              ? 'المحتوى مشترك بين جميع الزوار ومتزامن لحظياً.'
              : 'البيانات محفوظة في متصفح هذا الجهاز فقط.') + '</div></div>' +
          (server ? '' : '<button class="btn btn-ghost btn-sm" id="adminSetupBtn" type="button">' + ic('globe') +
            (cloud ? ' إعدادات الاتصال' : ' ربط قاعدة البيانات') + '</button>') + '</div>';
        var sb = $('#adminSetupBtn');
        if (sb) sb.addEventListener('click', adminSetupFromModal);
      });
      return;
    }

    if (tab === 'posts') {
      var posts = state.posts.slice().sort(function (a, b) { return b.created_at - a.created_at; });
      if (!posts.length) {
        body.innerHTML = '<p class="admin-loading">لا توجد منشورات بعد.</p>';
        return;
      }
      body.innerHTML = posts.map(function (p) {
        return '<div class="admin-row">' + avatarHtml(p.author_name, 'sm') +
          '<div class="admin-row__grow"><div class="admin-row__title">' + esc(p.author_name) +
          ' <span class="soft-badge">' + timeAgo(p.created_at) + '</span></div>' +
          '<div class="admin-row__sub">' + esc(excerpt(p.body, 90) || 'منشور بوسائط') + '</div>' +
          '<div class="admin-row__sub">' + fmtNum((p.likes || []).length) + ' إعجاب · ' +
          fmtNum((p.comments || []).length) + ' تعليق</div></div>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-delpost="' + esc(p.id) +
          '" style="color:var(--danger)">' + ic('trash') + ' حذف</button></div>';
      }).join('');
      $$('[data-admin-delpost]', body).forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.dataset.adminDelpost;
          askConfirm({
            title: 'حذف المنشور',
            text: 'سيتم حذف المنشور وجميع إعجاباته وتعليقاته نهائياً.',
            confirmText: 'حذف المنشور',
            danger: true,
            icon: 'trash'
          }).then(function (ok) {
            if (!ok) return;
            Store.deletePost(id).then(function () {
              toast('تم حذف المنشور.');
              return refreshPosts(true);
            }).then(function () {
              if (state.adminTab === 'posts') renderAdmin();
            }).catch(function (err) {
              toast(err.message || 'تعذر حذف المنشور.');
            });
          });
        });
      });
      return;
    }

    if (tab === 'users') {
      var list = state.profiles.slice().sort(function (a, b) {
        return (b.role === 'admin' ? 1 : 0) - (a.role === 'admin' ? 1 : 0) ||
          (a.created_at || 0) - (b.created_at || 0);
      });
      if (!list.length) {
        body.innerHTML = '<p class="admin-loading">لا يوجد أعضاء بعد.</p>';
        return;
      }
      body.innerHTML = list.map(function (u) {
        var count = state.posts.filter(function (p) { return p.author_id === u.id; }).length;
        return '<div class="admin-row">' + avatarHtml(u.name, 'sm') +
          '<div class="admin-row__grow"><div class="admin-row__title">' + esc(u.name) +
          (u.role === 'admin' ? ' <span class="soft-badge soft-badge--admin">إدارة</span>' : '') + '</div>' +
          '<div class="admin-row__sub">@' + esc(u.username || '') + '</div>' +
          '<div class="admin-row__sub">' + fmtNum(count) + ' منشور' +
          (u.created_at ? ' · انضم ' + fullDate(u.created_at) : '') + '</div></div>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-viewuser="' + esc(u.id) + '">' +
          ic('user') + ' عرض</button></div>';
      }).join('');
      $$('[data-admin-viewuser]', body).forEach(function (btn) {
        btn.addEventListener('click', function () {
          closeModal('#adminModal');
          navigate('#/profile/' + encodeURIComponent(btn.dataset.adminViewuser));
        });
      });
      return;
    }

    if (tab === 'visits') {
      body.innerHTML = '<div class="admin-loading">جاري تحميل الزيارات...</div>';
      Store.listVisits().then(function (visits) {
        if (state.adminTab !== 'visits') return;
        if (!visits.length) {
          body.innerHTML = '<p class="admin-loading">لا توجد زيارات مسجلة بعد.</p>';
          return;
        }
        body.innerHTML = '<div class="admin-row__sub" style="margin-bottom:10px">إجمالي الزيارات المسجلة: ' +
          fmtNum(visits.length) + '</div>' +
          visits.slice(0, 50).map(function (v) {
            var when = '';
            try { when = new Date(v.at).toLocaleString('ar-EG'); } catch (e) { when = ''; }
            return '<div class="admin-row"><span class="stat-card__ico">' + ic('eye') + '</span>' +
              '<div class="admin-row__grow"><div class="admin-row__title">زيارة · ' + esc(when) + '</div>' +
              '<div class="admin-row__sub admin-row__sub--ltr" style="text-align:right">' +
              esc(excerpt(v.ua || 'غير معروف', 70)) + '</div></div></div>';
          }).join('');
      }).catch(function (err) {
        if (state.adminTab === 'visits') {
          body.innerHTML = '<p class="admin-loading">' + esc(err.message || 'تعذر تحميل الزيارات.') + '</p>';
        }
      });
    }
  }

  /* ------------------------- عارض الوسائط ------------------------- */
  function openLightbox(url) {
    if (!url) return;
    var box = $('#lightbox');
    if (!box) return;
    $('#lbContent').innerHTML = '<img src="' + esc(url) + '" alt="">';
    box.classList.add('open');
    box.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    setTimeout(function () {
      var c = $('#lbClose');
      if (c) { try { c.focus(); } catch (e) {} }
    }, 50);
  }

  function closeLightbox() {
    var box = $('#lightbox');
    if (!box || !box.classList.contains('open')) return;
    box.classList.remove('open');
    box.setAttribute('aria-hidden', 'true');
    $('#lbContent').innerHTML = '';
    if (!anyModalOpen()) document.body.classList.remove('modal-open');
  }

  /* ------------------------- الدردشة العامة ------------------------- */
  function markChatSeen() {
    state.chatSeen = Date.now();
    LS.set('ms2_chat_seen', state.chatSeen);
    state.unread = 0;
  }

  function computeUnread() {
    var me = Store.getUser();
    state.unread = state.messages.filter(function (m) {
      return (!me || m.author_id !== me.id) && m.created_at > state.chatSeen;
    }).length;
  }

  function renderChat() {
    var box = $('#chatMsgs');
    if (!box) return;
    var me = Store.getUser();
    if (!state.messages.length) {
      box.innerHTML = '<p class="chat-empty">لا توجد رسائل بعد.<br>ابدأ النقاش واكتب أول رسالة.</p>';
      return;
    }
    box.innerHTML = state.messages.map(function (m) {
      var self = !!me && m.author_id === me.id;
      return '<div class="chat-msg ' + (self ? 'self' : 'other') + '">' +
        (self ? '' : '<span class="chat-msg__who">' + esc(m.author_name) + '</span>') +
        '<div class="chat-msg__bubble">' + esc(m.body) + '</div>' +
        '<span class="chat-msg__when">' + timeAgo(m.created_at) + '</span></div>';
    }).join('');
    if (state.chatOpen) box.scrollTop = box.scrollHeight;
  }

  function refreshMessages() {
    return Store.listMessages().then(function (messages) {
      state.messages = messages;
      if (state.chatOpen) markChatSeen(); else computeUnread();
      renderChat();
      updateBadges();
    }).catch(function (e) { console.error('refreshMessages', e); });
  }

  function setChatOpen(open) {
    open = !!open;
    state.chatOpen = open;
    var panel = $('#chatPanel');
    if (!panel) return;
    panel.classList.toggle('open', open);
    panel.setAttribute('aria-hidden', open ? 'false' : 'true');
    var fab = $('#chatToggle');
    if (fab) fab.classList.toggle('is-hidden', open);
    markChatSeen();
    if (open) {
      renderChat();
      var box = $('#chatMsgs');
      if (box) box.scrollTop = box.scrollHeight;
      var input = $('#chatInput');
      if (input) setTimeout(function () { try { input.focus(); } catch (e) {} }, 80);
    }
    updateBadges();
  }

  function submitChat(e) {
    e.preventDefault();
    var input = $('#chatInput');
    var body = input.value.trim();
    if (!body) { input.focus(); return; }
    if (!requireAuth('سجّل الدخول للمشاركة في الدردشة.')) return;
    var btn = $('#chatSend');
    if (btn) btn.disabled = true;
    Store.sendMessage(body).then(function () {
      input.value = '';
      if (btn) btn.disabled = false;
      markChatSeen();
      return refreshMessages();
    }).then(function () {
      try { input.focus(); } catch (e) {}
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      toast(err.message || 'تعذر إرسال الرسالة.');
    });
  }

  /* ------------------------- البحث والوسوم ------------------------- */
  function updateSearchClear() {
    var input = $('#searchInput'), btn = $('#searchClear');
    if (btn) btn.hidden = !(input && input.value.length);
  }

  function clearSearch(focus) {
    state.search = '';
    var input = $('#searchInput');
    if (input) {
      input.value = '';
      if (focus) { try { input.focus(); } catch (e) {} }
    }
    updateSearchClear();
    if ($('#postsRegion')) renderPostsRegion();
  }

  function openTag(tag) {
    var clean = String(tag || '').replace(/^#/, '').trim();
    if (!clean) return;
    state.exploreTag = clean;
    if (state.view === 'explore') renderView();
    else navigate('#/explore');
    window.scrollTo(0, 0);
  }

  /* ------------------------- القوائم المنسدلة ------------------------- */
  function closeUserMenu() {
    var m = $('#userMenu'), b = $('#userBtn');
    if (m) m.classList.remove('is-open');
    if (b) b.setAttribute('aria-expanded', 'false');
  }

  function closePostMenus() {
    $$('.post-menu-wrap .menu-pop').forEach(function (m) { m.classList.remove('is-open'); });
    $$('.post-menu-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  }

  /* ------------------------- ربط الأحداث العامة ------------------------- */
  function bindGlobalEvents() {
    var si = $('#searchInput');
    if (si) si.addEventListener('input', function () {
      state.search = si.value;
      updateSearchClear();
      if (si.value.trim() && !$('#postsRegion')) { navigate('#/'); return; }
      if ($('#postsRegion')) renderPostsRegion();
    });
    var sc = $('#searchClear');
    if (sc) sc.addEventListener('click', function () { clearSearch(true); });

    var themeBtn = $('#themeBtn');
    if (themeBtn) themeBtn.addEventListener('click', toggleTheme);
    var notifBtn = $('#notifBtn');
    if (notifBtn) notifBtn.addEventListener('click', function () { navigate('#/notifications'); });

    var userBtn = $('#userBtn');
    if (userBtn) userBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!Store.getUser()) { openAuth('signin'); return; }
      var menu = $('#userMenu');
      if (!menu) return;
      var willOpen = !menu.classList.contains('is-open');
      closePostMenus();
      closeUserMenu();
      if (willOpen) {
        menu.classList.add('is-open');
        userBtn.setAttribute('aria-expanded', 'true');
      }
    });
    var userMenu = $('#userMenu');
    if (userMenu) userMenu.addEventListener('click', function (e) {
      var item = e.target && e.target.closest ? e.target.closest('.menu-item') : null;
      if (item) closeUserMenu();
    });
    var menuLogout = $('#menuLogout');
    if (menuLogout) menuLogout.addEventListener('click', doLogout);
    var menuAdmin = $('#menuAdminBtn');
    if (menuAdmin) menuAdmin.addEventListener('click', function () { closeUserMenu(); openAdmin('stats'); });
    var adminBtn = $('#adminBtn');
    if (adminBtn) adminBtn.addEventListener('click', function () { openAdmin('stats'); });
    var sideChatBtn = $('#sideChatBtn');
    if (sideChatBtn) sideChatBtn.addEventListener('click', function () { setChatOpen(true); });
    var setupOpen = $('#setupOpen');
    if (setupOpen) setupOpen.addEventListener('click', openSetup);
    var aboutSetupBtn = $('#aboutSetupBtn');
    if (aboutSetupBtn) aboutSetupBtn.addEventListener('click', function () {
      if (Store.mode === 'server') { location.hash = '#/settings'; return; }
      openSetup();
    });

    // Auth modal
    var authClose = $('#authClose');
    if (authClose) authClose.addEventListener('click', closeAuth);
    var authModal = $('#authModal');
    if (authModal) authModal.addEventListener('click', function (e) { if (e.target === authModal) closeAuth(); });
    $$('.segmented__btn').forEach(function (b) {
      b.addEventListener('click', function () { setAuthMode(b.dataset.authMode); });
    });
    var authForm = $('#authForm');
    if (authForm) authForm.addEventListener('submit', submitAuth);
    var passToggle = $('#authPassToggle');
    if (passToggle) passToggle.addEventListener('click', function () {
      var p = $('#authPass');
      var show = p.type === 'password';
      p.type = show ? 'text' : 'password';
      passToggle.innerHTML = ic(show ? 'eye-off' : 'eye');
      passToggle.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
    });

    // Post modal
    var postClose = $('#postClose');
    if (postClose) postClose.addEventListener('click', closePostModal);
    var postCancel = $('#postCancel');
    if (postCancel) postCancel.addEventListener('click', closePostModal);
    var postModal = $('#postModal');
    if (postModal) postModal.addEventListener('click', function (e) { if (e.target === postModal) closePostModal(); });
    var postText = $('#postText');
    if (postText) postText.addEventListener('input', function () {
      var c = $('#postCounter');
      if (c) c.textContent = postText.value.length + ' / 2000';
    });
    var postForm = $('#postForm');
    if (postForm) postForm.addEventListener('submit', submitPost);
    var postFile = $('#postFile');
    if (postFile) postFile.addEventListener('change', function () {
      handlePostFile(postFile.files && postFile.files[0]);
      postFile.value = '';
    });
    var dropzone = $('#dropzone');
    if (dropzone) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.add('is-drag'); });
      });
      ['dragleave', 'dragend'].forEach(function (ev) {
        dropzone.addEventListener(ev, function () { dropzone.classList.remove('is-drag'); });
      });
      dropzone.addEventListener('drop', function (e) {
        e.preventDefault();
        dropzone.classList.remove('is-drag');
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) handlePostFile(f);
      });
      dropzone.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (postFile) postFile.click(); }
      });
    }
    var fileRemove = $('#fileRemove');
    if (fileRemove) fileRemove.addEventListener('click', function () {
      pickedFile = null;
      if (previewUrl) { try { URL.revokeObjectURL(previewUrl); } catch (e) {} previewUrl = null; }
      if ($('#fileName')) $('#fileName').hidden = true;
      var pv = $('#uploadPreview');
      if (pv) { pv.hidden = true; pv.innerHTML = ''; }
    });

    // Setup modal
    var setupClose = $('#setupClose');
    if (setupClose) setupClose.addEventListener('click', closeSetup);
    var setupModal = $('#setupModal');
    if (setupModal) setupModal.addEventListener('click', function (e) { if (e.target === setupModal) closeSetup(); });
    var setupSave = $('#setupSave');
    if (setupSave) setupSave.addEventListener('click', saveSetup);
    var setupCopy = $('#setupCopy');
    if (setupCopy) setupCopy.addEventListener('click', function () {
      var code = $('#setupCode') ? $('#setupCode').textContent : '';
      if (code) copyText(code, 'تم نسخ كود الإعداد.');
    });
    ['#setupUrl', '#setupKey'].forEach(function (sel) {
      var f = $(sel);
      if (f) f.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveSetup(); }
      });
    });

    // Admin modal
    var adminClose = $('#adminClose');
    if (adminClose) adminClose.addEventListener('click', function () { closeModal('#adminModal'); });
    var adminModal = $('#adminModal');
    if (adminModal) adminModal.addEventListener('click', function (e) { if (e.target === adminModal) closeModal('#adminModal'); });
    $$('.admin-tab').forEach(function (t) {
      t.addEventListener('click', function () {
        if (!isAdminRole(Store.getUser())) return;
        state.adminTab = t.dataset.atab;
        renderAdmin();
      });
    });

    // Confirm & lightbox
    var confirmOk = $('#confirmOk');
    if (confirmOk) confirmOk.addEventListener('click', function () { resolveConfirm(true); });
    var confirmCancel = $('#confirmCancel');
    if (confirmCancel) confirmCancel.addEventListener('click', function () { resolveConfirm(false); });
    var confirmModal = $('#confirmModal');
    if (confirmModal) confirmModal.addEventListener('click', function (e) { if (e.target === confirmModal) resolveConfirm(false); });
    var lbClose = $('#lbClose');
    if (lbClose) lbClose.addEventListener('click', closeLightbox);
    var lightbox = $('#lightbox');
    if (lightbox) lightbox.addEventListener('click', function (e) { if (e.target === lightbox) closeLightbox(); });

    // Chat
    var chatForm = $('#chatForm');
    if (chatForm) chatForm.addEventListener('submit', submitChat);
    var chatToggle = $('#chatToggle');
    if (chatToggle) chatToggle.addEventListener('click', function () { setChatOpen(true); });
    var chatClose = $('#chatClose');
    if (chatClose) chatClose.addEventListener('click', function () { setChatOpen(false); });

    // Delegation
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (!t.closest('.user-menu-wrap')) closeUserMenu();
      if (!t.closest('.post-menu-wrap')) closePostMenus();

      var el;
      if ((el = t.closest('[data-open-auth]'))) { openAuth(el.dataset.openAuth || 'signin'); return; }
      if ((el = t.closest('[data-open-composer]'))) { openPostModal('any'); return; }
      if ((el = t.closest('[data-clear-tag]'))) { state.exploreTag = null; renderView(); return; }
      if ((el = t.closest('[data-clear-search]'))) { clearSearch(true); return; }
      if ((el = t.closest('[data-tag]'))) { openTag(el.dataset.tag); return; }
      if ((el = t.closest('[data-trend-tag]'))) { openTag(el.dataset.trendTag); return; }
      if ((el = t.closest('[data-uid]'))) { navigate('#/profile/' + encodeURIComponent(el.dataset.uid)); return; }
    });

    // Keyboard
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === '/' && !typing && !document.body.classList.contains('modal-open') &&
          !($('#lightbox') && $('#lightbox').classList.contains('open'))) {
        e.preventDefault();
        if (si) { try { si.focus(); si.select(); } catch (err) {} }
        return;
      }
      if (e.key !== 'Escape') return;
      if ($('#lightbox') && $('#lightbox').classList.contains('open')) { closeLightbox(); return; }
      if ($('#confirmModal') && $('#confirmModal').classList.contains('open')) { resolveConfirm(false); return; }
      var open = null;
      ['#adminModal', '#postModal', '#setupModal', '#authModal'].forEach(function (sel) {
        if (open) return;
        var el = $(sel);
        if (el && el.classList.contains('open')) open = sel;
      });
      if (open) {
        if (open === '#postModal') closePostModal();
        else if (open === '#authModal') closeAuth();
        else if (open === '#setupModal') closeSetup();
        else closeModal(open);
        return;
      }
      if (state.chatOpen) { setChatOpen(false); return; }
      if ($('#userMenu') && $('#userMenu').classList.contains('is-open')) { closeUserMenu(); return; }
      closePostMenus();
      if (si && document.activeElement === si && si.value) clearSearch(false);
    });

    window.addEventListener('hashchange', function () { handleRoute(false); });
  }

  /* ------------------------- الإقلاع ------------------------- */
  function bindStoreCallbacks() {
    Store.onChange(function () {
      refreshPosts();
      refreshProfiles();
      refreshMessages();
    });
    Store.onAuthChange(function (u) { handleAuthChange(u); });
  }

  function bootApp() {
    lastAuthId = Store.getUser() ? Store.getUser().id : null;
    var savedSeen = Number(LS.get('ms2_chat_seen', 0)) || 0;
    state.chatSeen = savedSeen || Date.now();
    updateChrome();
    renderView();
    refreshProfiles().then(function () {
      return Promise.all([refreshPosts(true), refreshMessages()]);
    }).catch(function (e) { console.error('boot', e); });
    setTimeout(function () {
      try { Store.recordVisit(); } catch (e) {}
    }, 1200);
  }

  function probeServer() {
    if (!ServerStore || !/^https?:$/.test(location.protocol)) return Promise.resolve(null);
    return fetch('api/health', { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        return data && data.ok === true && data.service === 'mediashare' ? ServerStore : null;
      })
      .catch(function () { return null; });
  }

  function start() {
    postSubmitIdle = $('#postSubmit') ? $('#postSubmit').innerHTML : 'نشر المنشور';
    initTheme();
    bindGlobalEvents();
    probeServer().then(function (serverStore) {
      if (serverStore) Store = serverStore;
      return Store.init();
    }).then(function () {
      bindStoreCallbacks();
      bootApp();
    }).catch(function (err) {
      console.error('Store init failed', err);
      if (Store === CloudStore || Store === ServerStore) {
        toast('تعذر الاتصال بالخادم. تم التحويل للوضع المحلي مؤقتاً.');
        Store = LocalStore;
        Store.init().then(function () {
          bindStoreCallbacks();
          bootApp();
        }).catch(function () { toast('تعذر تهيئة التطبيق.'); });
      } else {
        toast('تعذر تهيئة التطبيق.');
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

})();
