/* app.js - 今天吃什么 前端逻辑 */
(function () {
  'use strict';

  // ---------- 状态 ----------
  var state = {
    socket: null,
    code: null,
    role: null,         // 'orderer' | 'cook'
    dishes: [],         // 全部菜谱
    cats: [],
    menu: [],           // 今日菜单
    curCat: '全部',
    search: '',
    peerOnline: false,
    connected: false,
  };

  // ---------- DOM ----------
  function $(id) { return document.getElementById(id); }
  var el = {
    appbar: $('appbar'),
    connDot: $('connDot'),
    peerStatus: $('peerStatus'),
    screenWelcome: $('screen-welcome'),
    screenRoom: $('screen-room'),
    btnOrderer: $('btnOrderer'),
    btnCook: $('btnCook'),
    joinBox: $('joinBox'),
    joinCode: $('joinCode'),
    btnJoin: $('btnJoin'),
    joinErr: $('joinErr'),
    roomCodeChip: $('roomCodeChip'),
    roomCode: $('roomCode'),
    roleBadge: $('roleBadge'),
    btnShare: $('btnShare'),
    btnLeave: $('btnLeave'),
    menuCount: $('menuCount'),
    menuList: $('menuList'),
    menuEmpty: $('menuEmpty'),
    btnClear: $('btnClear'),
    peerTyping: $('peerTyping'),
    searchInput: $('searchInput'),
    catChips: $('catChips'),
    dishGrid: $('dishGrid'),
    dishEmpty: $('dishEmpty'),
    recipeModal: $('recipeModal'),
    recipeBody: $('recipeBody'),
    shareModal: $('shareModal'),
    qrBox: $('qrBox'),
    shareUrl: $('shareUrl'),
    btnCopyLink: $('btnCopyLink'),
    btnWebShare: $('btnWebShare'),
    btnCopyCode: $('btnCopyCode'),
    toast: $('toast'),
  };

  var DIFF = { 1: '简单', 2: '中等', 3: '较难' };
  var STATUS = {
    todo: { label: '待做', cls: 'st-todo', next: 'cooking' },
    cooking: { label: '烹饪中', cls: 'st-cooking', next: 'done' },
    done: { label: '已完成', cls: 'st-done', next: 'todo' },
  };

  // ---------- 工具 ----------
  function show(s) { s.classList.remove('hidden'); }
  function hide(s) { s.classList.add('hidden'); }
  var toastTimer = null;
  function toast(msg) {
    el.toast.textContent = msg;
    show(el.toast);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { hide(el.toast); }, 1600);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function inMenu(dishId) {
    return state.menu.some(function (i) { return i.dishId === dishId; });
  }
  function saveSession() {
    try { sessionStorage.setItem('te_room', JSON.stringify({ code: state.code, role: state.role })); } catch (e) {}
  }
  function loadSession() {
    try { return JSON.parse(sessionStorage.getItem('te_room') || 'null'); } catch (e) { return null; }
  }

  // ---------- 菜谱加载 ----------
  function loadDishes(cb) {
    fetch('/api/dishes').then(function (r) { return r.json(); }).then(function (d) {
      state.dishes = d.dishes || [];
      state.cats = ['全部'].concat(d.categories || []);
      if (cb) cb();
    }).catch(function () { toast('菜谱加载失败，请刷新'); });
  }

  // ---------- Socket ----------
  function connectSocket() {
    state.socket = io({ transports: ['websocket', 'polling'] });
    var s = state.socket;
    s.on('connect', function () {
      state.connected = true;
      el.connDot.classList.add('on');
      // 断线重连后自动回到房间
      var ses = loadSession();
      if (ses && ses.code && state.code == null) {
        joinRoom(ses.code, ses.role);
      }
    });
    s.on('disconnect', function () {
      state.connected = false;
      el.connDot.classList.remove('on');
      setPeer(false);
    });
    s.on('roomCreated', function (d) {
      state.code = d.code; state.role = d.role;
      enterRoom(d.room);
      saveSession();
      openShare();
    });
    s.on('roomJoined', function (d) {
      state.code = d.code; state.role = d.role;
      enterRoom(d.room);
      saveSession();
      toast('已加入房间 ' + d.code);
    });
    s.on('errorMsg', function (d) { toast(d.msg || '出错了'); });
    s.on('menuUpdated', function (d) {
      state.menu = d.menu || [];
      renderMenu();
    });
    s.on('presence', function (p) {
      setPeer(!!(state.role === 'orderer' ? p.cook : p.orderer));
    });
    s.on('peerJoined', function (d) { toast('对方加入了（' + (d.role === 'orderer' ? '点菜者' : '做饭者') + '）'); });
    s.on('peerLeft', function (d) { toast('对方离开了'); });
    s.on('peerTyping', function (d) {
      show(el.peerTyping);
      clearTimeout(state._typingT);
      state._typingT = setTimeout(function () { hide(el.peerTyping); }, 1500);
    });
  }

  function setPeer(on) {
    state.peerOnline = on;
    el.peerStatus.textContent = on ? '对方在线' : '对方离线';
    el.peerStatus.style.opacity = on ? '1' : '.7';
  }

  function createRoom() {
    var name = state.role === 'orderer' ? '点菜者' : '做饭者';
    state.socket.emit('createRoom', { name: name });
  }
  function joinRoom(code, role) {
    el.joinErr.textContent = '';
    state.socket.emit('joinRoom', { code: code, name: role === 'cook' ? '做饭者' : '点菜者' });
  }

  // ---------- 进入房间 ----------
  function enterRoom(room) {
    hide(el.screenWelcome); show(el.screenRoom); show(el.appbar);
    el.roomCode.textContent = state.code;
    el.roleBadge.textContent = state.role === 'orderer' ? '点菜者 · 我' : '做饭者 · 我';
    el.roleBadge.className = 'role-badge ' + (state.role === 'cook' ? 'cook' : '');
    el.btnClear.classList.toggle('hidden', state.role !== 'orderer');
    state.menu = (room && room.menu) || [];
    renderCategories();
    renderDishes();
    renderMenu();
  }

  // ---------- 渲染: 分类 ----------
  function renderCategories() {
    el.catChips.innerHTML = '';
    state.cats.forEach(function (c) {
      var b = document.createElement('button');
      b.className = 'chip' + (c === state.curCat ? ' active' : '');
      b.textContent = c;
      b.onclick = function () { state.curCat = c; renderCategories(); renderDishes(); };
      el.catChips.appendChild(b);
    });
  }

  // ---------- 渲染: 菜品网格 ----------
  function renderDishes() {
    var q = state.search.trim().toLowerCase();
    var list = state.dishes.filter(function (d) {
      if (state.curCat !== '全部' && d.category !== state.curCat) return false;
      if (!q) return true;
      var hay = (d.name + ' ' + d.category + ' ' + (d.flavors || []).join(' ') + ' ' + (d.ingredients || []).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    el.dishGrid.innerHTML = '';
    el.dishEmpty.classList.toggle('hidden', list.length > 0);
    list.forEach(function (d) {
      var added = inMenu(d.id);
      var card = document.createElement('div');
      card.className = 'dish-card';
      var tags = (d.flavors || []).map(function (f) { return '<span class="tag flavor">' + esc(f) + '</span>'; }).join('');
      card.innerHTML =
        '<div class="dc-top"><span class="dc-emoji">' + d.emoji + '</span>' +
        '<span class="dc-name">' + esc(d.name) + '</span></div>' +
        '<div class="dc-tags">' + tags + '</div>' +
        '<div class="dc-foot"><span class="dc-time">⏱ ' + d.time + '分钟</span>' +
        '<button class="dc-add' + (added ? ' added' : '') + '">' + (added ? '已加' : '＋加入') + '</button></div>';
      // 点击卡片(非按钮)预览菜谱
      card.onclick = function (e) {
        if (e.target.classList.contains('dc-add')) return;
        openRecipe(d.id);
      };
      card.querySelector('.dc-add').onclick = function (e) {
        e.stopPropagation();
        if (added) { toast('已在菜单中'); return; }
        addDish(d.id);
      };
      el.dishGrid.appendChild(card);
    });
  }

  // ---------- 加菜 ----------
  function addDish(dishId) {
    if (!state.code) return;
    state.socket.emit('addDish', { code: state.code, dishId: dishId });
    toast('已加入今日菜单 🎉');
    state.socket.emit('typingDish', { code: state.code, name: '对方' });
  }

  // ---------- 渲染: 今日菜单 ----------
  function renderMenu() {
    el.menuCount.textContent = state.menu.length;
    el.menuList.innerHTML = '';
    el.menuEmpty.classList.toggle('hidden', state.menu.length > 0);
    state.menu.forEach(function (item) {
      var st = STATUS[item.status] || STATUS.todo;
      var div = document.createElement('div');
      div.className = 'menu-item';
      div.innerHTML =
        '<span class="mi-emoji">' + item.emoji + '</span>' +
        '<div class="mi-main"><div class="mi-name">' + esc(item.name) + '</div>' +
        '<div class="mi-meta">' + esc(item.category) + ' · ' + item.time + '分钟 · ' +
        (item.addedBy === 'orderer' ? '点菜者点' : '做饭者点') + '</div></div>' +
        '<button class="mi-status ' + st.cls + '">' + st.label + '</button>' +
        '<button class="mi-del">✕</button>';
      // 点击整条 -> 看做法
      div.querySelector('.mi-main').onclick = function () { openRecipe(item.dishId); };
      div.querySelector('.mi-emoji').onclick = function () { openRecipe(item.dishId); };
      // 状态切换 (协作)
      div.querySelector('.mi-status').onclick = function (e) {
        e.stopPropagation();
        state.socket.emit('setStatus', { code: state.code, itemId: item.itemId, status: st.next });
      };
      // 删除 (点菜者可删)
      div.querySelector('.mi-del').onclick = function (e) {
        e.stopPropagation();
        if (state.role !== 'orderer') { toast('只有点菜者能删菜哦'); return; }
        state.socket.emit('removeDish', { code: state.code, itemId: item.itemId });
      };
      el.menuList.appendChild(div);
    });
    // 同步菜品网格中的"已加"标记
    renderDishes();
  }

  // ---------- 菜谱详情 ----------
  function openRecipe(dishId) {
    var d = state.dishes.find(function (x) { return x.id === dishId; });
    if (!d) {
      // 兜底: 从接口取
      fetch('/api/dish/' + dishId).then(function (r) { return r.json(); }).then(function (dd) { fillRecipe(dd); });
      return;
    }
    fillRecipe(d);
  }
  function fillRecipe(d) {
    var ings = (d.ingredients || []).map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('');
    var steps = (d.steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var flavors = (d.flavors || []).map(function (f) { return '<span class="rm">' + esc(f) + '</span>'; }).join('');
    el.recipeBody.innerHTML =
      '<div class="recipe-emoji">' + d.emoji + '</div>' +
      '<h2>' + esc(d.name) + '</h2>' +
      '<div class="recipe-meta">' +
      '<span class="rm">' + esc(d.category) + '</span>' + flavors +
      '<span class="rm">⏱ ' + d.time + ' 分钟</span>' +
      '<span class="rm">难度 ' + (DIFF[d.difficulty] || '—') + '</span></div>' +
      '<div class="sec-title">🧺 食材</div><ul class="ing-list">' + ings + '</ul>' +
      '<div class="sec-title">👩‍🍳 做法</div><ol class="steps">' + steps + '</ol>' +
      (d.tip ? '<div class="tip">💡 小贴士：' + esc(d.tip) + '</div>' : '');
    show(el.recipeModal);
  }
  function closeModal(id) { hide($(id)); }

  // ---------- 分享 ----------
  function openShare() {
    if (!state.code) return;
    show(el.shareModal);
    el.qrBox.innerHTML = '生成中…';
    fetch('/api/room/' + state.code + '/qr').then(function (r) { return r.json(); }).then(function (d) {
      el.qrBox.innerHTML = '<img src="' + d.qr + '" alt="房间二维码" />';
      el.shareUrl.textContent = d.url;
      state._shareUrl = d.url;
    }).catch(function () { el.qrBox.innerHTML = '二维码生成失败'; });
  }

  // ---------- 复制 ----------
  function copyText(text, ok) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(ok); }).catch(function () { fallbackCopy(text, ok); });
    } else { fallbackCopy(text, ok); }
  }
  function fallbackCopy(text, ok) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(ok); } catch (e) { toast('复制失败'); }
    document.body.removeChild(ta);
  }

  // ---------- 事件绑定 ----------
  function bind() {
    el.btnOrderer.onclick = function () { if (state.socket && !state.code) createRoom(); };
    el.btnCook.onclick = function () { show(el.joinBox); setTimeout(function () { el.joinCode.focus(); }, 100); };
    el.btnJoin.onclick = function () {
      var c = (el.joinCode.value || '').trim().toUpperCase();
      if (c.length < 4) { el.joinErr.textContent = '请输入完整的房间码'; return; }
      joinRoom(c, 'cook');
    };
    el.joinCode.oninput = function () { el.joinCode.value = el.joinCode.value.toUpperCase(); el.joinErr.textContent = ''; };
    el.joinCode.onkeydown = function (e) { if (e.key === 'Enter') el.btnJoin.click(); };

    el.roomCodeChip.onclick = function () { copyText(state.code, '房间码已复制: ' + state.code); };
    el.btnShare.onclick = openShare;
    el.btnLeave.onclick = function () {
      try { sessionStorage.removeItem('te_room'); } catch (e) {}
      location.reload();
    };
    el.btnClear.onclick = function () {
      if (state.role !== 'orderer') return;
      state.socket.emit('clearMenu', { code: state.code });
    };

    el.searchInput.oninput = function () { state.search = el.searchInput.value; renderDishes(); };

    el.btnCopyLink.onclick = function () { copyText(state._shareUrl || location.href, '链接已复制'); };
    el.btnCopyCode.onclick = function () { copyText(state.code, '房间码已复制: ' + state.code); };
    if (navigator.share) {
      show(el.btnWebShare);
      el.btnWebShare.onclick = function () {
        navigator.share({ title: '今天吃什么', text: '来点菜啦！房间码 ' + state.code, url: state._shareUrl || location.href }).catch(function () {});
      };
    }

    // 关闭弹层
    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
      b.onclick = function () { closeModal(b.getAttribute('data-close')); };
    });
    el.recipeModal.onclick = function (e) { if (e.target === el.recipeModal) hide(el.recipeModal); };
    el.shareModal.onclick = function (e) { if (e.target === el.shareModal) hide(el.shareModal); };
  }

  // ---------- 启动 ----------
  function start() {
    bind();
    loadDishes(function () { renderCategories(); renderDishes(); });
    connectSocket();

    // URL 带 ?code= 自动进入加入流程
    var params = new URLSearchParams(location.search);
    var code = params.get('code');
    if (code) {
      el.joinCode.value = code.toUpperCase();
      show(el.joinBox);
    }
    // 已有会话则提示可重连
    var ses = loadSession();
    if (ses && ses.code && !code) {
      el.joinCode.value = ses.code;
      show(el.joinBox);
    }

    // 注册 Service Worker (PWA 安装)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
