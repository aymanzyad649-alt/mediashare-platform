/* ============================================================
   ميدياشير — طبقة البيانات (store.js)
   تخزين محلي (localStorage) + تخزين سحابي (Supabase)
   بنفس الواجهة البرمجية، مع إمكانية التبديل بينهما بسلاسة.
   ============================================================ */
(function () {
  'use strict';

  var LS = {
    get: function (key, fallback) {
      try {
        var raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    },
    del: function (key) {
      try { localStorage.removeItem(key); } catch (e) {}
    }
  };

  function uid() {
    return 'id_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function letterOf(name) {
    var n = String(name || '').trim();
    return n ? n.charAt(0).toUpperCase() : '?';
  }

  /* ------------------------- الإعدادات ------------------------- */
  var BASE = window.MS_CONFIG || {};
  var OVERRIDE = LS.get('ms2_cfg', null) || {};
  var CFG = {
    SITE_NAME: BASE.SITE_NAME || 'ميدياشير',
    SUPABASE_URL: String(OVERRIDE.url || BASE.SUPABASE_URL || '').trim(),
    SUPABASE_ANON_KEY: String(OVERRIDE.key || BASE.SUPABASE_ANON_KEY || '').trim(),
    ADMIN_USERNAME: BASE.ADMIN_USERNAME || 'admin'
  };

  var KEY_USERS = 'ms2_users';
  var KEY_SESSION = 'ms2_session';
  var KEY_POSTS = 'ms2_posts';
  var KEY_CHAT = 'ms2_chat';
  var KEY_VISITS = 'ms2_visits';

  /* ------------------------- التخزين المحلي ------------------------- */
  var LocalStore = {
    mode: 'local',
    user: null,
    _changeCb: null,
    _authCb: null,

    init: function () {
      var self = this;
      var users = LS.get(KEY_USERS, null);
      if (!Array.isArray(users) || !users.length) {
        users = [{
          id: 'admin',
          username: String(CFG.ADMIN_USERNAME).toLowerCase(),
          password: '123456',
          name: 'مدير المنصة',
          role: 'admin',
          avatar: 'م',
          bio: 'الحساب الرسمي لإدارة منصة ميدياشير.',
          created_at: Date.now() - 1000 * 60 * 60 * 24 * 30
        }];
        LS.set(KEY_USERS, users);
      }
      if (!LS.get(KEY_POSTS, null)) LS.set(KEY_POSTS, this._seedPosts());
      if (!LS.get(KEY_CHAT, null)) LS.set(KEY_CHAT, this._seedChat());

      var sid = LS.get(KEY_SESSION, null);
      if (sid) {
        this.user = users.filter(function (u) { return u.id === sid; })[0] || null;
      }

      window.addEventListener('storage', function (e) {
        if (!e.key || e.key.indexOf('ms2_') !== 0) return;
        if (e.key === 'ms2_theme_pref' || e.key === 'ms2_cfg') return;
        var prevId = self.user ? self.user.id : null;
        var sessionId = LS.get(KEY_SESSION, null);
        var list = LS.get(KEY_USERS, []);
        var next = sessionId ? list.filter(function (u) { return u.id === sessionId; })[0] || null : null;
        self.user = next || null;
        if ((next ? next.id : null) !== prevId && self._authCb) self._authCb(self.user);
        if (self._changeCb) self._changeCb();
      });

      return Promise.resolve();
    },

    _seedPosts: function () {
      var now = Date.now();
      return [
        {
          id: 'p_welcome',
          author_id: 'admin',
          author_name: 'مدير المنصة',
          author_avatar: 'م',
          body: 'أهلاً بك في ميدياشير.\nمساحة عربية لمشاركة الأفكار والصور والفيديو مع المجتمع. ابدأ باستكشاف المنشورات، أو أنشئ حسابك للتفاعل والتعليق.',
          media_url: null,
          media_type: null,
          created_at: now - 1000 * 60 * 18,
          likes: [],
          comments: []
        },
        {
          id: 'p_tips',
          author_id: 'admin',
          author_name: 'مدير المنصة',
          author_avatar: 'م',
          body: 'نصائح لمشاركة أفضل:\n• اكتب عنواناً واضحاً لفكرتك.\n• أرفق صورة أو مقطعاً قصيراً عندما يكون ذلك مفيداً.\n• حافظ على احترام الآخرين في التعليقات والدردشة.',
          media_url: null,
          media_type: null,
          created_at: now - 1000 * 60 * 60 * 5,
          likes: [],
          comments: []
        }
      ];
    },

    _seedChat: function () {
      return [{
        id: 'm_welcome',
        author_id: 'admin',
        author_name: 'مدير المنصة',
        author_avatar: 'م',
        body: 'مرحباً بالجميع في الدردشة العامة.',
        created_at: Date.now() - 1000 * 60 * 45
      }];
    },

    _emitChange: function () { if (this._changeCb) this._changeCb(); },
    onAuthChange: function (cb) { this._authCb = cb; },
    onChange: function (cb) { this._changeCb = cb; },
    getUser: function () { return this.user; },

    signIn: function (username, password) {
      var uname = String(username || '').trim().toLowerCase();
      var users = LS.get(KEY_USERS, []);
      var u = users.filter(function (x) {
        return x.username.toLowerCase() === uname && x.password === password;
      })[0];
      if (!u) return Promise.reject(new Error('اسم المستخدم أو كلمة المرور غير صحيحة.'));
      this.user = u;
      LS.set(KEY_SESSION, u.id);
      if (this._authCb) this._authCb(u);
      return Promise.resolve(u);
    },

    signUp: function (username, password, name) {
      var uname = String(username || '').trim().toLowerCase();
      var users = LS.get(KEY_USERS, []);
      if (users.some(function (x) { return x.username.toLowerCase() === uname; })) {
        return Promise.reject(new Error('اسم المستخدم مستخدم بالفعل، جرّب اسماً آخر.'));
      }
      var display = String(name || '').trim() || uname;
      var u = {
        id: uid(),
        username: uname,
        password: password,
        name: display,
        role: 'user',
        avatar: letterOf(display),
        bio: '',
        created_at: Date.now()
      };
      users.push(u);
      LS.set(KEY_USERS, users);
      this.user = u;
      LS.set(KEY_SESSION, u.id);
      if (this._authCb) this._authCb(u);
      return Promise.resolve(u);
    },

    signOut: function () {
      this.user = null;
      LS.del(KEY_SESSION);
      if (this._authCb) this._authCb(null);
      return Promise.resolve();
    },

    updateProfile: function (data) {
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      var users = LS.get(KEY_USERS, []);
      var u = users.filter(function (x) { return x.id === this.user.id; }.bind(this))[0];
      if (!u) return Promise.reject(new Error('تعذر العثور على الحساب.'));
      u.name = String(data.name || '').trim() || u.name;
      u.bio = String(data.bio || '').trim();
      u.avatar = letterOf(u.name);
      LS.set(KEY_USERS, users);
      this.user = u;
      if (this._authCb) this._authCb(u);
      this._emitChange();
      return Promise.resolve(u);
    },

    listPosts: function () {
      var posts = LS.get(KEY_POSTS, []);
      return Promise.resolve(posts.slice().sort(function (a, b) { return b.created_at - a.created_at; }));
    },

    _readFile: function (file) {
      if (!file) return Promise.resolve(null);
      if (file.size > 2.2 * 1024 * 1024) {
        return Promise.reject(new Error('حجم الملف أكبر من 2 ميجابايت في الوضع التجريبي.'));
      }
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function (ev) {
          resolve({
            url: ev.target.result,
            type: String(file.type || '').indexOf('video') === 0 ? 'video' : 'image'
          });
        };
        reader.onerror = function () { reject(new Error('تعذر قراءة الملف.')); };
        reader.readAsDataURL(file);
      });
    },

    createPost: function (data) {
      var self = this;
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      return this._readFile(data.file).then(function (media) {
        var posts = LS.get(KEY_POSTS, []);
        var post = {
          id: uid(),
          author_id: self.user.id,
          author_name: self.user.name,
          author_avatar: self.user.avatar || letterOf(self.user.name),
          body: String(data.body || '').trim(),
          media_url: media ? media.url : null,
          media_type: media ? media.type : null,
          created_at: Date.now(),
          likes: [],
          comments: []
        };
        posts.push(post);
        LS.set(KEY_POSTS, posts);
        self._emitChange();
        return post;
      });
    },

    deletePost: function (id) {
      var posts = LS.get(KEY_POSTS, []).filter(function (p) { return p.id !== id; });
      LS.set(KEY_POSTS, posts);
      this._emitChange();
      return Promise.resolve();
    },

    toggleLike: function (postId) {
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      var posts = LS.get(KEY_POSTS, []);
      var p = posts.filter(function (x) { return x.id === postId; })[0];
      if (!p) return Promise.resolve();
      p.likes = p.likes || [];
      var i = p.likes.indexOf(this.user.id);
      if (i >= 0) p.likes.splice(i, 1); else p.likes.push(this.user.id);
      LS.set(KEY_POSTS, posts);
      this._emitChange();
      return Promise.resolve();
    },

    addComment: function (postId, body) {
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      var posts = LS.get(KEY_POSTS, []);
      var p = posts.filter(function (x) { return x.id === postId; })[0];
      if (!p) return Promise.resolve();
      p.comments = p.comments || [];
      p.comments.push({
        id: uid(),
        author_id: this.user.id,
        author_name: this.user.name,
        author_avatar: this.user.avatar || letterOf(this.user.name),
        body: String(body || '').trim(),
        created_at: Date.now()
      });
      LS.set(KEY_POSTS, posts);
      this._emitChange();
      return Promise.resolve();
    },

    deleteComment: function (postId, commentId) {
      var posts = LS.get(KEY_POSTS, []);
      var p = posts.filter(function (x) { return x.id === postId; })[0];
      if (!p) return Promise.resolve();
      p.comments = (p.comments || []).filter(function (c) { return c.id !== commentId; });
      LS.set(KEY_POSTS, posts);
      this._emitChange();
      return Promise.resolve();
    },

    listMessages: function () {
      var msgs = LS.get(KEY_CHAT, []);
      return Promise.resolve(msgs.slice().sort(function (a, b) { return a.created_at - b.created_at; }));
    },

    sendMessage: function (body) {
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      var msgs = LS.get(KEY_CHAT, []);
      msgs.push({
        id: uid(),
        author_id: this.user.id,
        author_name: this.user.name,
        author_avatar: this.user.avatar || letterOf(this.user.name),
        body: String(body || '').trim(),
        created_at: Date.now()
      });
      LS.set(KEY_CHAT, msgs);
      this._emitChange();
      return Promise.resolve();
    },

    listProfiles: function () {
      var users = LS.get(KEY_USERS, []);
      return Promise.resolve(users.map(function (u) {
        return {
          id: u.id,
          username: u.username,
          name: u.name,
          avatar: u.avatar || letterOf(u.name),
          role: u.role || 'user',
          bio: u.bio || '',
          created_at: u.created_at || Date.now()
        };
      }));
    },

    recordVisit: function () {
      var visits = LS.get(KEY_VISITS, []);
      visits.push({ at: Date.now(), ua: String(navigator.userAgent || '').slice(0, 140), page: 'feed' });
      if (visits.length > 200) visits = visits.slice(-200);
      LS.set(KEY_VISITS, visits);
      return Promise.resolve();
    },

    listVisits: function () {
      return Promise.resolve(LS.get(KEY_VISITS, []).slice().reverse());
    }
  };

  /* ------------------------- التخزين السحابي ------------------------- */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-src="' + src + '"]');
      if (existing && existing.dataset.loaded === '1') { resolve(); return; }
      var s = existing || document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.src = src;
      s.onload = function () { s.dataset.loaded = '1'; resolve(); };
      s.onerror = function () { reject(new Error('تعذر تحميل مكتبة الاتصال.')); };
      if (!existing) document.head.appendChild(s);
    });
  }

  var CloudStore = {
    mode: 'cloud',
    user: null,
    sb: null,
    _changeCb: null,
    _authCb: null,
    _reloadTimer: null,

    init: function () {
      var self = this;
      return loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js')
        .then(function () {
          if (!window.supabase || !window.supabase.createClient) {
            throw new Error('مكتبة Supabase لم يتم تحميلها.');
          }
          self.sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
          return self.sb.auth.getSession();
        })
        .then(function (res) {
          var session = res && res.data ? res.data.session : null;
          if (!session || !session.user) return null;
          return self._loadProfile(session.user.id).then(function (u) {
            self.user = u;
            return u;
          });
        })
        .then(function () {
          self.sb.auth.onAuthStateChange(function (event, session) {
            if (event === 'SIGNED_OUT') {
              self.user = null;
              if (self._authCb) self._authCb(null);
            } else if (event === 'TOKEN_REFRESHED') {
              return;
            } else if (session && session.user) {
              self._loadProfile(session.user.id).then(function (u) {
                if (!u) return;
                self.user = u;
                if (self._authCb) self._authCb(u);
              }).catch(function () {});
            }
          });
          self._subscribe();
        });
    },

    _mapProfile: function (p) {
      if (!p) return null;
      var display = p.display_name || p.username;
      return {
        id: p.id,
        username: p.username,
        name: display,
        avatar: p.avatar_letter || letterOf(display),
        role: p.role || 'user',
        bio: p.bio || '',
        created_at: p.created_at ? new Date(p.created_at).getTime() : Date.now()
      };
    },

    _loadProfile: function (id) {
      var self = this;
      return this.sb.from('profiles').select('*').eq('id', id).maybeSingle()
        .then(function (res) {
          if (res.error) throw res.error;
          return self._mapProfile(res.data);
        });
    },

    _subscribe: function () {
      var self = this;
      var channel = this.sb.channel('ms-realtime');
      ['posts', 'comments', 'likes', 'messages', 'profiles'].forEach(function (table) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table: table }, function () {
          clearTimeout(self._reloadTimer);
          self._reloadTimer = setTimeout(function () {
            if (self._changeCb) self._changeCb();
          }, 350);
        });
      });
      channel.subscribe();
    },

    _email: function (username) {
      return String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '') + '@mediashare.local';
    },

    _emitChange: function () { if (this._changeCb) this._changeCb(); },
    onAuthChange: function (cb) { this._authCb = cb; },
    onChange: function (cb) { this._changeCb = cb; },
    getUser: function () { return this.user; },

    signIn: function (username, password) {
      var self = this;
      return this.sb.auth.signInWithPassword({ email: this._email(username), password: password })
        .then(function (res) {
          if (res.error) throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة.');
          return self._loadProfile(res.data.user.id);
        })
        .then(function (u) {
          if (!u) throw new Error('تعذر العثور على الملف الشخصي لهذا الحساب.');
          self.user = u;
          if (self._authCb) self._authCb(u);
          return u;
        });
    },

    signUp: function (username, password, name) {
      var self = this;
      if (String(password).length < 6) {
        return Promise.reject(new Error('كلمة المرور يجب ألا تقل عن 6 أحرف.'));
      }
      return this.sb.auth.signUp({
        email: this._email(username),
        password: password,
        options: { data: { username: String(username).trim().toLowerCase(), display_name: String(name || '').trim() || username } }
      }).then(function (res) {
        if (res.error) {
          var msg = String(res.error.message || '');
          if (/already|registered|exists/i.test(msg)) throw new Error('اسم المستخدم مستخدم بالفعل، جرّب اسماً آخر.');
          throw new Error(msg || 'تعذر إنشاء الحساب.');
        }
        if (!res.data.session) {
          throw new Error('تم إنشاء الحساب لكن تأكيد البريد مفعّل. من Supabase: Authentication ← Sign In / Providers ← عطّل Confirm email ثم أعد المحاولة.');
        }
        return self._loadProfile(res.data.user.id);
      }).then(function (u) {
        if (!u) throw new Error('تم إنشاء الحساب لكن تعذر تحميل الملف الشخصي. تأكد من تشغيل supabase/schema.sql.');
        self.user = u;
        if (self._authCb) self._authCb(u);
        return u;
      });
    },

    signOut: function () {
      this.user = null;
      return this.sb.auth.signOut().catch(function () {});
    },

    updateProfile: function (data) {
      var self = this;
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      var name = String(data.name || '').trim() || this.user.name;
      return this.sb.from('profiles')
        .update({ display_name: name, avatar_letter: letterOf(name), bio: String(data.bio || '').trim() })
        .eq('id', this.user.id)
        .select('*')
        .single()
        .then(function (res) {
          if (res.error) throw new Error(res.error.message || 'تعذر حفظ التغييرات.');
          self.user = self._mapProfile(res.data);
          if (self._authCb) self._authCb(self.user);
          self._emitChange();
          return self.user;
        });
    },

    listPosts: function () {
      return this.sb.from('posts')
        .select('*, likes(user_id), comments(*)')
        .order('created_at', { ascending: false })
        .limit(100)
        .then(function (res) {
          if (res.error) throw res.error;
          return (res.data || []).map(function (p) {
            return {
              id: p.id,
              author_id: p.author_id,
              author_name: p.author_name,
              author_avatar: p.author_avatar || letterOf(p.author_name),
              body: p.body || '',
              media_url: p.media_url,
              media_type: p.media_type,
              created_at: new Date(p.created_at).getTime(),
              likes: (p.likes || []).map(function (l) { return l.user_id; }),
              comments: (p.comments || []).map(function (c) {
                return {
                  id: c.id,
                  author_id: c.author_id,
                  author_name: c.author_name,
                  author_avatar: c.author_avatar || letterOf(c.author_name),
                  body: c.body,
                  created_at: new Date(c.created_at).getTime()
                };
              }).sort(function (a, b) { return a.created_at - b.created_at; })
            };
          });
        });
    },

    createPost: function (data) {
      var self = this;
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      var upload = Promise.resolve(null);
      if (data.file) {
        var ext = (String(data.file.name).split('.').pop() || 'bin').toLowerCase();
        var path = self.user.id + '/' + Date.now() + '.' + ext;
        upload = self.sb.storage.from('media').upload(path, data.file, { upsert: false })
          .then(function (res) {
            if (res.error) throw new Error('تعذر رفع الملف: ' + res.error.message);
            var pub = self.sb.storage.from('media').getPublicUrl(path);
            return {
              url: pub.data.publicUrl,
              type: String(data.file.type || '').indexOf('video') === 0 ? 'video' : 'image'
            };
          });
      }
      return upload.then(function (media) {
        return self.sb.from('posts').insert({
          author_id: self.user.id,
          author_name: self.user.name,
          author_avatar: self.user.avatar,
          body: String(data.body || '').trim(),
          media_url: media ? media.url : null,
          media_type: media ? media.type : null
        }).select().single();
      }).then(function (res) {
        if (res.error) throw new Error(res.error.message || 'تعذر نشر المنشور.');
        return res.data;
      });
    },

    deletePost: function (id) {
      return this.sb.from('posts').delete().eq('id', id).then(function (res) {
        if (res.error) throw new Error(res.error.message || 'تعذر حذف المنشور.');
      });
    },

    toggleLike: function (postId) {
      var self = this;
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      return this.sb.from('likes').select('post_id').eq('post_id', postId).eq('user_id', this.user.id)
        .then(function (res) {
          if (res.error) throw new Error(res.error.message);
          if (res.data && res.data.length) {
            return self.sb.from('likes').delete().eq('post_id', postId).eq('user_id', self.user.id);
          }
          return self.sb.from('likes').insert({ post_id: postId, user_id: self.user.id });
        })
        .then(function (res) {
          if (res && res.error) throw new Error(res.error.message);
        });
    },

    addComment: function (postId, body) {
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      return this.sb.from('comments').insert({
        post_id: postId,
        author_id: this.user.id,
        author_name: this.user.name,
        author_avatar: this.user.avatar,
        body: String(body || '').trim()
      }).then(function (res) {
        if (res.error) throw new Error(res.error.message || 'تعذر إضافة التعليق.');
      });
    },

    deleteComment: function (postId, commentId) {
      return this.sb.from('comments').delete().eq('id', commentId).then(function (res) {
        if (res.error) throw new Error(res.error.message || 'تعذر حذف التعليق.');
      });
    },

    listMessages: function () {
      return this.sb.from('messages').select('*')
        .order('created_at', { ascending: true }).limit(200)
        .then(function (res) {
          if (res.error) throw res.error;
          return (res.data || []).map(function (m) {
            return {
              id: m.id,
              author_id: m.author_id,
              author_name: m.author_name,
              author_avatar: m.author_avatar || letterOf(m.author_name),
              body: m.body,
              created_at: new Date(m.created_at).getTime()
            };
          });
        });
    },

    sendMessage: function (body) {
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      return this.sb.from('messages').insert({
        author_id: this.user.id,
        author_name: this.user.name,
        author_avatar: this.user.avatar,
        body: String(body || '').trim()
      }).then(function (res) {
        if (res.error) throw new Error(res.error.message || 'تعذر إرسال الرسالة.');
      });
    },

    listProfiles: function () {
      return this.sb.from('profiles').select('*')
        .order('created_at', { ascending: true }).limit(80)
        .then(function (res) {
          if (res.error) throw res.error;
          return (res.data || []).map(function (p) {
            var display = p.display_name || p.username;
            return {
              id: p.id,
              username: p.username,
              name: display,
              avatar: p.avatar_letter || letterOf(display),
              role: p.role || 'user',
              bio: p.bio || '',
              created_at: p.created_at ? new Date(p.created_at).getTime() : Date.now()
            };
          });
        });
    },

    recordVisit: function () {
      return this.sb.from('visits').insert({
        page: 'feed',
        user_agent: String(navigator.userAgent || '').slice(0, 200),
        referrer: String(document.referrer || '').slice(0, 200)
      }).then(function () {}).catch(function () {});
    },

    listVisits: function () {
      return this.sb.from('visits').select('*')
        .order('created_at', { ascending: false }).limit(60)
        .then(function (res) {
          if (res.error) throw res.error;
          return (res.data || []).map(function (v) {
            return {
              at: new Date(v.created_at).getTime(),
              ua: v.user_agent || '',
              page: v.page || ''
            };
          });
        });
    }
  };

  /* ------------------------- سيرفر ميدياشير (Node + SQLite) ------------------------- */
  var ServerStore = {
    mode: 'server',
    user: null,
    _changeCb: null,
    _authCb: null,
    _es: null,
    _timer: null,

    init: function () {
      var self = this;
      var token = LS.get('ms2_token', null);
      var ready = Promise.resolve();
      if (token) {
        ready = this._api('api/me').then(function (res) {
          self.user = res.user || null;
        }).catch(function () {
          self.user = null;
          LS.del('ms2_token');
        });
      }
      return ready.then(function () { self._connectEvents(); });
    },

    _api: function (url, options) {
      var opts = options || {};
      var headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
      var token = LS.get('ms2_token', null);
      if (token) headers.Authorization = 'Bearer ' + token;
      opts.headers = headers;
      opts.cache = 'no-store';
      return fetch(url, opts).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.error || 'تعذر تنفيذ الطلب على السيرفر.');
          return data;
        });
      });
    },

    _connectEvents: function () {
      if (this._es || typeof EventSource === 'undefined') return;
      var self = this;
      try {
        this._es = new EventSource('api/events');
        this._es.onmessage = function () { self._scheduleChange(); };
      } catch (e) { /* ignore */ }
    },

    _scheduleChange: function () {
      var self = this;
      clearTimeout(this._timer);
      this._timer = setTimeout(function () {
        if (self._changeCb) self._changeCb();
      }, 180);
    },

    _readFile: function (file) {
      if (!file) return Promise.resolve(null);
      if (file.size > 15 * 1024 * 1024) {
        return Promise.reject(new Error('حجم الملف أكبر من 15 ميجابايت على السيرفر.'));
      }
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function (ev) { resolve(ev.target.result); };
        reader.onerror = function () { reject(new Error('تعذر قراءة الملف.')); };
        reader.readAsDataURL(file);
      });
    },

    onAuthChange: function (cb) { this._authCb = cb; },
    onChange: function (cb) { this._changeCb = cb; },
    getUser: function () { return this.user; },

    signIn: function (username, password) {
      var self = this;
      return this._api('api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username, password: password })
      }).then(function (res) {
        LS.set('ms2_token', res.token);
        self.user = res.user;
        if (self._authCb) self._authCb(self.user);
        return self.user;
      });
    },

    signUp: function (username, password, name) {
      var self = this;
      return this._api('api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username: username, password: password, name: name })
      }).then(function (res) {
        LS.set('ms2_token', res.token);
        self.user = res.user;
        if (self._authCb) self._authCb(self.user);
        return self.user;
      });
    },

    signOut: function () {
      var self = this;
      var done = function () {
        LS.del('ms2_token');
        self.user = null;
        if (self._authCb) self._authCb(null);
      };
      return this._api('api/auth/logout', { method: 'POST' }).then(done, done);
    },

    updateProfile: function (data) {
      var self = this;
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      return this._api('api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name: data.name, bio: data.bio })
      }).then(function (res) {
        self.user = res.user;
        if (self._authCb) self._authCb(self.user);
        self._scheduleChange();
        return self.user;
      });
    },

    listPosts: function () {
      return this._api('api/posts').then(function (res) { return res.posts || []; });
    },

    createPost: function (data) {
      var self = this;
      if (!this.user) return Promise.reject(new Error('سجّل الدخول أولاً.'));
      return this._readFile(data.file).then(function (dataUrl) {
        var payload = { body: String(data.body || '').trim() };
        if (dataUrl) payload.media = { dataUrl: dataUrl };
        return self._api('api/posts', { method: 'POST', body: JSON.stringify(payload) });
      }).then(function (res) {
        self._scheduleChange();
        return res.post;
      });
    },

    deletePost: function (id) {
      var self = this;
      return this._api('api/posts/' + encodeURIComponent(id), { method: 'DELETE' }).then(function () {
        self._scheduleChange();
      });
    },

    toggleLike: function (postId) {
      var self = this;
      return this._api('api/posts/' + encodeURIComponent(postId) + '/like', { method: 'POST' }).then(function () {
        self._scheduleChange();
      });
    },

    addComment: function (postId, body) {
      var self = this;
      return this._api('api/posts/' + encodeURIComponent(postId) + '/comments', {
        method: 'POST',
        body: JSON.stringify({ body: body })
      }).then(function () { self._scheduleChange(); });
    },

    deleteComment: function (postId, commentId) {
      var self = this;
      return this._api('api/comments/' + encodeURIComponent(commentId), { method: 'DELETE' })
        .then(function () { self._scheduleChange(); });
    },

    listMessages: function () {
      return this._api('api/messages').then(function (res) { return res.messages || []; });
    },

    sendMessage: function (body) {
      var self = this;
      return this._api('api/messages', {
        method: 'POST',
        body: JSON.stringify({ body: body })
      }).then(function () { self._scheduleChange(); });
    },

    listProfiles: function () {
      return this._api('api/profiles').then(function (res) { return res.profiles || []; });
    },

    recordVisit: function () {
      return this._api('api/visits', {
        method: 'POST',
        body: JSON.stringify({
          page: 'feed',
          userAgent: String(navigator.userAgent || '').slice(0, 200),
          referrer: String(document.referrer || '').slice(0, 200)
        })
      }).catch(function () {});
    },

    listVisits: function () {
      return this._api('api/admin/visits').then(function (res) { return res.visits || []; });
    }
  };

  window.MS = {
    LS: LS,
    CFG: CFG,
    uid: uid,
    esc: esc,
    letterOf: letterOf,
    LocalStore: LocalStore,
    CloudStore: CloudStore,
    ServerStore: ServerStore
  };
})();
