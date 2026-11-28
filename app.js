/* ==================== STORAGE HELPERS ==================== */
const DB = {
  get(k, d){ try{ return JSON.parse(localStorage.getItem(k)) ?? d; }catch(e){ return d; } },
  set(k, v){ localStorage.setItem(k, JSON.stringify(v)); }
};

const KEY_USERS = 'ms_users_v2';
const KEY_SESSION = 'ms_session_v2';
const KEY_POSTS = 'ms_posts_v2';
const KEY_CHAT = 'ms_chat_v2';
const KEY_THEME = 'ms_theme_v2';

/* Seed admin */
let users = DB.get(KEY_USERS, null);
if(!users){
  users = [{ id:'admin', username:'admin', password:'123456', name:'المدير', role:'admin', avatar:'أ' }];
  DB.set(KEY_USERS, users);
}

/* Seed posts */
let posts = DB.get(KEY_POSTS, null);
if(!posts){
  posts = [
    {
      id:'p1', author:'المدير', authorId:'admin', avatar:'أ', role:'admin',
      text:'مرحباً بكم في منصة ميدياشير! 🎉\nهذه منصة تواصل اجتماعي حديثة. استمتعوا بمشاهدة المحتوى والتفاعل معه.',
      media:'https://picsum.photos/seed/welcome/900/500', mediaType:'image',
      time:Date.now()-1000*60*30, likes:12, comments:[
        {author:'أحمد علي', avatar:'أ', text:'منصة رائعة! 🔥', time:Date.now()-1000*60*20},
        {author:'سارة محمد', avatar:'س', text:'تصميم جميل جداً 👏', time:Date.now()-1000*60*10}
      ]
    },
    {
      id:'p2', author:'المدير', authorId:'admin', avatar:'أ', role:'admin',
      text:'نصيحة اليوم: اهتم بأداء موقعك، فسرعة التحميل تؤثر على تجربة المستخدم ومحركات البحث.',
      media:'https://picsum.photos/seed/tip/900/500', mediaType:'image',
      time:Date.now()-1000*60*60*5, likes:34, comments:[
        {author:'محمود حسن', avatar:'م', text:'نصيحة مهمة جداً، شكراً لك', time:Date.now()-1000*60*60*4}
      ]
    },
    {
      id:'p3', author:'المدير', authorId:'admin', avatar:'أ', role:'admin',
      text:'مشروع جديد قادم قريباً... ترقبوا! 🚀',
      media:null, mediaType:null,
      time:Date.now()-1000*60*60*24, likes:56, comments:[]
    }
  ];
  DB.set(KEY_POSTS, posts);
}

/* Seed chat */
let chat = DB.get(KEY_CHAT, null);
if(!chat){
  chat = [
    { id:'c1', user:'أحمد علي', avatar:'أ', text:'أهلاً بالجميع في الشات! 👋', time:Date.now()-1000*60*15 },
    { id:'c2', user:'سارة محمد', avatar:'س', text:'أهلاً بك، المنصة جميلة جداً', time:Date.now()-1000*60*10 }
  ];
  DB.set(KEY_CHAT, chat);
}

/* ==================== STATE ==================== */
let session = DB.get(KEY_SESSION, null);
let isSignup = false;
let chatOpen = false;
let unread = 0;
let lastChatCount = chat.length;

/* ==================== ELEMENTS ==================== */
const $ = id => document.getElementById(id);
const postsContainer = $('postsContainer');
const feed = $('feed');

/* ==================== UTILS ==================== */
function toast(msg){
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(()=>t.classList.remove('show'), 2500);
}
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function timeAgo(ts){
  const diff = Math.floor((Date.now()-ts)/1000);
  if(diff < 60) return 'الآن';
  if(diff < 3600) return `منذ ${Math.floor(diff/60)} دقيقة`;
  if(diff < 86400) return `منذ ${Math.floor(diff/3600)} ساعة`;
  return `منذ ${Math.floor(diff/86400)} يوم`;
}
function savePosts(){ DB.set(KEY_POSTS, posts); }
function saveChat(){ DB.set(KEY_CHAT, chat); }

/* ==================== THEME ==================== */
const savedTheme = DB.get(KEY_THEME, 'light');
if(savedTheme === 'dark') document.body.classList.add('dark');
$('themeBtn').onclick = () => {
  document.body.classList.toggle('dark');
  DB.set(KEY_THEME, document.body.classList.contains('dark') ? 'dark' : 'light');
};

/* ==================== AUTH ==================== */
function openAuth(){
  $('authModal').classList.add('open');
}
function closeAuth(){
  $('authModal').classList.remove('open');
}
$('authClose').onclick = closeAuth;
$('authSwitch').onclick = () => {
  isSignup = !isSignup;
  $('authTitle').textContent = isSignup ? 'إنشاء حساب جديد' : 'تسجيل الدخول';
  $('authSubmit').textContent = isSignup ? 'إنشاء الحساب' : 'دخول';
  $('authSwitch').textContent = isSignup ? 'لديك حساب؟ سجل الدخول' : 'إنشاء حساب جديد';
  $('authMsg').className = 'msg';
};

function authMsg(text, isErr){
  const el = $('authMsg');
  el.textContent = text;
  el.className = 'msg ' + (isErr ? 'err' : 'ok');
}

$('authSubmit').onclick = () => {
  const u = $('authUser').value.trim();
  const p = $('authPass').value.trim();
  if(!u || !p){ authMsg('يرجى ملء جميع الحقول', true); return; }

  if(isSignup){
    if(users.some(x => x.username === u)){ authMsg('اسم المستخدم موجود بالفعل', true); return; }
    const newUser = {
      id:'u_'+Date.now(), username:u, password:p,
      name:u, role:'user', avatar:u.charAt(0).toUpperCase()
    };
    users.push(newUser);
    DB.set(KEY_USERS, users);
    session = newUser;
    DB.set(KEY_SESSION, session);
    closeAuth();
    applySession();
    toast('تم إنشاء الحساب بنجاح! 🎉');
  } else {
    const found = users.find(x => x.username === u && x.password === p);
    if(!found){ authMsg('اسم المستخدم أو كلمة المرور غير صحيحة', true); return; }
    session = found;
    DB.set(KEY_SESSION, session);
    closeAuth();
    applySession();
    toast('مرحباً ' + session.name + ' 👋');
  }
  $('authUser').value = '';
  $('authPass').value = '';
};

function logout(){
  session = null;
  localStorage.removeItem(KEY_SESSION);
  applySession();
  toast('تم تسجيل الخروج');
}

function applySession(){
  const logged = !!session;
  const isAdmin = logged && session.role === 'admin';

  // header avatar
  $('userBtn').textContent = logged ? (session.avatar || session.name.charAt(0)) : 'ز';
  $('userBtn').onclick = () => {
    if(!logged){ openAuth(); return; }
    if(confirm('تسجيل الخروج من الحساب؟')) logout();
  };

  // sidebar
  $('sideUserName').textContent = logged ? session.name : 'زيارة';
  const sideAvatar = document.querySelector('.sidebar-left .side-item .avatar');
  if(sideAvatar) sideAvatar.textContent = logged ? (session.avatar || session.name.charAt(0)) : 'ز';

  // composer admin only
  $('composer').style.display = isAdmin ? 'block' : 'none';
  $('composerAvatar').textContent = logged ? (session.avatar || session.name.charAt(0)) : 'أ';

  // admin button
  $('adminBtn').style.display = isAdmin ? 'flex' : 'none';

  // if not logged, show auth after short delay
  if(!logged){
    setTimeout(()=>{ if(!session) openAuth(); }, 400);
  }
}

/* ==================== RENDER POSTS ==================== */
function renderPosts(){
  if(posts.length === 0){
    postsContainer.innerHTML = `<div class="post" style="padding:40px;text-align:center;color:var(--text-2)">لا توجد منشورات بعد</div>`;
    return;
  }
  postsContainer.innerHTML = posts.map(post => {
    const liked = session && post.likesBy && post.likesBy.includes(session.id);
    const mediaHtml = post.media
      ? (post.mediaType === 'video'
          ? `<div class="post-media"><video controls src="${post.media}"></video></div>`
          : `<div class="post-media"><img src="${post.media}" alt="media" loading="lazy"></div>`)
      : '';
    const commentsHtml = (post.comments || []).map(c => `
      <div class="comment">
        <div class="avatar sm" style="background:linear-gradient(135deg,#1877f2,#7b2ff7)">${escapeHtml(c.avatar || '?')}</div>
        <div class="body">
          <div class="cname">${escapeHtml(c.author)}</div>
          ${escapeHtml(c.text)}
          <div style="font-size:11px;color:var(--text-2);margin-top:2px">${timeAgo(c.time)}</div>
        </div>
      </div>`).join('');

    return `
    <article class="post" data-id="${post.id}">
      <div class="post-head">
        <div class="avatar" style="background:linear-gradient(135deg,#1877f2,#7b2ff7)">${escapeHtml(post.avatar || '?')}</div>
        <div class="info">
          <div class="name">${escapeHtml(post.author)} ${post.role==='admin' ? '<span class="verified">✓</span>' : ''}</div>
          <div class="time">${timeAgo(post.time)} · 🌐</div>
        </div>
        <button class="dots" title="خيارات">⋯</button>
      </div>
      ${post.text ? `<div class="post-text">${escapeHtml(post.text)}</div>` : ''}
      ${mediaHtml}
      <div class="post-stats">
        <div class="reacts"><span class="react-bubble">👍</span> ${post.likes || 0}</div>
        <div>${(post.comments||[]).length} تعليق</div>
      </div>
      <div class="post-actions">
        <button class="post-action like-btn ${liked ? 'liked' : ''}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M7 10v11H4a1 1 0 01-1-1v-9a1 1 0 011-1h3zm0 0l4-7a2 2 0 013 1.8V9h5.5a2 2 0 011.9 2.6l-2.2 8A2 2 0 0117.3 21H7"/></svg>
          <span>أعجبني</span>
        </button>
        <button class="post-action comment-btn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 11.5a8.4 8.4 0 01-9 8.4 8.6 8.6 0 01-3.8-.9L3 21l1.9-4.7A8.4 8.4 0 0112 3a8.4 8.4 0 019 8.5z"/></svg>
          <span>تعليق</span>
        </button>
        <button class="post-action share-btn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/></svg>
          <span>مشاركة</span>
        </button>
      </div>
      <div class="comments">
        <div class="comment-list">${commentsHtml}</div>
        <div class="comment-input">
          <input class="comment-field" placeholder="اكتب تعليقاً...">
          <button class="btn btn-blue btn-sm send-comment">نشر</button>
        </div>
      </div>
    </article>`;
  }).join('');

  // bind events
  postsContainer.querySelectorAll('.post').forEach(el => {
    const id = el.dataset.id;
    const post = posts.find(p => p.id === id);
    if(!post) return;

    el.querySelector('.like-btn').onclick = () => {
      if(!session){ toast('سجل الدخول للتفاعل'); openAuth(); return; }
      if(!post.likesBy) post.likesBy = [];
      const i = post.likesBy.indexOf(session.id);
      if(i >= 0){ post.likesBy.splice(i,1); post.likes--; }
      else { post.likesBy.push(session.id); post.likes++; }
      savePosts();
      renderPosts();
    };

    el.querySelector('.comment-btn').onclick = () => {
      el.querySelector('.comment-field').focus();
    };

    el.querySelector('.share-btn').onclick = () => {
      toast('تم نسخ رابط المنشور');
    };

    el.querySelector('.send-comment').onclick = () => {
      const inp = el.querySelector('.comment-field');
      const text = inp.value.trim();
      if(!text) return;
      if(!session){ toast('سجل الدخول للتعليق'); openAuth(); return; }
      post.comments = post.comments || [];
      post.comments.push({
        author: session.name, avatar: session.avatar || session.name.charAt(0),
        text, time: Date.now()
      });
      savePosts();
      renderPosts();
      toast('تم إضافة تعليقك');
    };

    el.querySelector('.comment-field').addEventListener('keypress', e => {
      if(e.key === 'Enter'){ e.preventDefault(); el.querySelector('.send-comment').click(); }
    });
  });
}

/* ==================== CREATE POST ==================== */
let selectedFile = null;
let selectedFileData = null;

function openPostModal(){
  if(!session || session.role !== 'admin'){ toast('النشر متاح للأدمن فقط'); return; }
  $('postModal').classList.add('open');
  $('postText').value = '';
  $('postFile').value = '';
  selectedFile = null; selectedFileData = null;
  $('uploadPreview').style.display = 'none';
  $('uploadPreview').innerHTML = '';
  $('postMsg').className = 'msg';
}
function closePostModal(){ $('postModal').classList.remove('open'); }

$('composerInput').onclick = openPostModal;
$('photoBtn').onclick = () => { openPostModal(); $('postFile').click(); };
$('videoBtn').onclick = () => { openPostModal(); $('postFile').click(); };
$('liveBtn').onclick = () => { toast('البث المباشر قريباً'); };
$('postClose').onclick = closePostModal;

$('postFile').onchange = (e) => {
  const f = e.target.files[0];
  if(!f) return;
  if(f.size > 8 * 1024 * 1024){ toast('حجم الملف كبير (الحد 8 ميجا)'); e.target.value=''; return; }
  selectedFile = f;
  const reader = new FileReader();
  reader.onload = ev => {
    selectedFileData = ev.target.result;
    const isVideo = f.type.startsWith('video');
    $('uploadPreview').innerHTML = isVideo
      ? `<video controls src="${selectedFileData}"></video>`
      : `<img src="${selectedFileData}" alt="preview">`;
    $('uploadPreview').style.display = 'block';
  };
  reader.readAsDataURL(f);
};

$('postSubmit').onclick = () => {
  const text = $('postText').value.trim();
  if(!text && !selectedFileData){
    $('postMsg').textContent = 'اكتب نصاً أو أرفق وسائط';
    $('postMsg').className = 'msg err';
    return;
  }
  const post = {
    id:'p_'+Date.now(),
    author: session.name, authorId: session.id,
    avatar: session.avatar || session.name.charAt(0),
    role:'admin',
    text,
    media: selectedFileData,
    mediaType: selectedFile ? (selectedFile.type.startsWith('video') ? 'video' : 'image') : null,
    time: Date.now(),
    likes: 0, likesBy: [], comments: []
  };
  posts.unshift(post);
  savePosts();
  closePostModal();
  renderPosts();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  toast('تم نشر المنشور ✅');
};

/* ==================== CHAT ==================== */
const chatChannel = ('BroadcastChannel' in window) ? new BroadcastChannel('ms_chat') : null;

function renderChat(){
  const box = $('chatMsgs');
  box.innerHTML = chat.map(m => {
    const self = session && m.userId === session.id;
    return `<div class="chat-msg ${self ? 'self' : 'other'}">
      ${self ? '' : `<div class="who">${escapeHtml(m.user)}</div>`}
      ${escapeHtml(m.text)}
    </div>`;
  }).join('');
  box.scrollTop = box.scrollHeight;
}

function addChatMessage(text){
  if(!session){ toast('سجل الدخول للشات'); openAuth(); return; }
  const msg = {
    id:'c_'+Date.now(), userId: session.id, user: session.name,
    avatar: session.avatar || session.name.charAt(0),
    text, time: Date.now()
  };
  chat.push(msg);
  saveChat();
  renderChat();
  if(chatChannel) chatChannel.postMessage({ type:'new', msg });
}

$('chatToggle').onclick = () => {
  chatOpen = !chatOpen;
  $('chatPanel').classList.toggle('open', chatOpen);
  if(chatOpen){
    unread = 0;
    $('chatBadge').style.display = 'none';
    renderChat();
  }
};
$('chatClose').onclick = () => {
  chatOpen = false;
  $('chatPanel').classList.remove('open');
};
$('chatSend').onclick = () => {
  const inp = $('chatInput');
  const t = inp.value.trim();
  if(!t) return;
  addChatMessage(t);
  inp.value = '';
};
$('chatInput').addEventListener('keypress', e => {
  if(e.key === 'Enter'){ e.preventDefault(); $('chatSend').click(); }
});
$('msgBtn').onclick = () => { $('chatToggle').click(); };

if(chatChannel){
  chatChannel.onmessage = (e) => {
    if(e.data.type === 'new'){
      chat = DB.get(KEY_CHAT, []);
      renderChat();
      if(!chatOpen){
        unread++;
        const b = $('chatBadge');
        b.textContent = unread;
        b.style.display = 'flex';
      }
    }
  };
}

/* ==================== CONTACTS ==================== */
const contacts = [
  {name:'أحمد علي', avatar:'أ', color:'#1877f2', online:true},
  {name:'سارة محمد', avatar:'س', color:'#e41e3f', online:true},
  {name:'محمود حسن', avatar:'م', color:'#00a400', online:false},
  {name:'نورا إبراهيم', avatar:'ن', color:'#f7b928', online:true},
  {name:'خالد سعيد', avatar:'خ', color:'#7b2ff7', online:false},
  {name:'ليلى أحمد', avatar:'ل', color:'#00bcd4', online:true}
];
function renderContacts(){
  $('contactsList').innerHTML = contacts.map(c => `
    <div class="contact">
      <div class="contact-wrap">
        <div class="avatar sm" style="background:${c.color}">${c.avatar}</div>
        ${c.online ? '<div class="online"></div>' : ''}
      </div>
      <span>${c.name}</span>
    </div>`).join('');
}

/* ==================== SEARCH ==================== */
$('searchInput').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  if(!q){ renderPosts(); return; }
  const filtered = posts.filter(p =>
    (p.text||'').toLowerCase().includes(q) || (p.author||'').toLowerCase().includes(q)
  );
  const original = posts;
  posts = filtered;
  renderPosts();
  posts = original;
});

/* ==================== NAV ==================== */
document.querySelectorAll('.nav-tab').forEach(t => {
  t.onclick = () => {
    document.querySelectorAll('.nav-tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
  };
});
document.querySelectorAll('.side-item').forEach(s => {
  s.onclick = () => {
    const nav = s.dataset.nav;
    if(nav === 'profile'){
      if(session) toast('الملف الشخصي: ' + session.name);
      else openAuth();
    } else if(nav === 'friends'){
      toast('الأصدقاء: ' + contacts.length + ' جهة اتصال');
    } else if(nav === 'saved'){
      toast('لا توجد عناصر محفوظة');
    } else if(nav === 'groups'){
      toast('المجموعات قريباً');
    } else if(nav === 'video'){
      toast('الفيديوهات قريباً');
    } else if(nav === 'market'){
      toast('السوق قريباً');
    }
  };
});
$('adminBtn').onclick = () => {
  toast('مرحباً أدمن! يمكنك النشر من مربع "بماذا تفكر؟"');
  window.scrollTo({top:0, behavior:'smooth'});
};
$('addStory').onclick = () => toast('إنشاء القصص قريباً');

/* ==================== INIT ==================== */
applySession();
renderPosts();
renderChat();
renderContacts();

/* refresh time labels every 60s */
setInterval(() => { renderPosts(); }, 60000);