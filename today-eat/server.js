// server.js - 今天吃什么 后端实时服务
// 技术栈: Express (静态资源 + REST) + Socket.IO (两端实时互动)
// 数据持久化: 内存 + 本地 JSON 文件 (适配 Render 免费层单实例)

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DISHES_FILE = path.join(DATA_DIR, 'dishes.json');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');

// ---------- 加载菜谱 ----------
let DISHES = { count: 0, dishes: [] };
try {
  DISHES = JSON.parse(fs.readFileSync(DISHES_FILE, 'utf8'));
  console.log(`[菜谱] 已加载 ${DISHES.count} 道菜谱`);
} catch (e) {
  console.error('[菜谱] 加载失败:', e.message);
}

// ---------- 房间持久化 ----------
let rooms = {}; // code -> room
function loadRooms() {
  try {
    if (fs.existsSync(ROOMS_FILE)) {
      rooms = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'));
      // 清理在线状态（重启后都视为离线）
      for (const code in rooms) {
        rooms[code].members = {};
      }
      console.log(`[房间] 已恢复 ${Object.keys(rooms).length} 个房间`);
    }
  } catch (e) {
    console.error('[房间] 恢复失败:', e.message);
  }
}
let saveTimer = null;
function saveRooms() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(ROOMS_FILE, JSON.stringify(rooms), 'utf8');
    } catch (e) {
      console.error('[房间] 保存失败:', e.message);
    }
  }, 400);
}

// ---------- 工具 ----------
function genCode(len = 5) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉易混字符
  let s = '';
  do {
    s = '';
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  } while (rooms[s]); // 避免碰撞
  return s;
}
function publicRoom(room) {
  return {
    code: room.code,
    createdAt: room.createdAt,
    menu: room.menu,
    presence: room.presence,
  };
}

// ---------- Express ----------
const app = express();
app.use(express.json());
app.use(express.static(PUBLIC_DIR));

// 菜谱接口（前端用于搜索/筛选）
app.get('/api/dishes', (req, res) => {
  res.json(DISHES);
});
app.get('/api/dish/:id', (req, res) => {
  const d = (DISHES.dishes || []).find(x => x.id === req.params.id);
  if (!d) return res.status(404).json({ error: '未找到该菜品' });
  res.json(d);
});

// 房间存在性校验 + 二维码（供创建方分享）
app.get('/api/room/:code', (req, res) => {
  const room = rooms[req.params.code.toUpperCase()];
  if (!room) return res.status(404).json({ exists: false });
  res.json({ exists: true, code: room.code, createdAt: room.createdAt });
});
app.get('/api/room/:code/qr', async (req, res) => {
  const room = rooms[req.params.code.toUpperCase()];
  if (!room) return res.status(404).json({ error: '房间不存在' });
  const url = `${req.protocol}://${req.get('host')}/?code=${room.code}`;
  try {
    const dataUrl = await QRCode.toDataURL(url, { width: 320, margin: 1 });
    res.json({ url, qr: dataUrl });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 健康检查
app.get('/healthz', (req, res) => res.json({ ok: true, dishes: DISHES.count, rooms: Object.keys(rooms).length }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// ---------- Socket.IO 实时互动 ----------
io.on('connection', (socket) => {
  let myCode = null;

  socket.on('createRoom', ({ name } = {}) => {
    const code = genCode();
    rooms[code] = {
      code,
      createdAt: Date.now(),
      menu: [],
      members: {},
      presence: { orderer: false, cook: false },
    };
    myCode = code;
    rooms[code].members[socket.id] = { role: 'orderer', name: name || '点菜者' };
    rooms[code].presence.orderer = true;
    socket.join(code);
    saveRooms();
    socket.emit('roomCreated', { code, role: 'orderer', room: publicRoom(rooms[code]) });
  });

  socket.on('joinRoom', ({ code, name } = {}) => {
    const c = (code || '').toString().toUpperCase().trim();
    const room = rooms[c];
    if (!room) {
      socket.emit('errorMsg', { msg: '房间不存在，请确认房间码是否正确' });
      return;
    }
    // 角色分配：点菜者优先留给创建者；新加入者默认做饭者
    let role = 'cook';
    const hasOrderer = Object.values(room.members).some(m => m.role === 'orderer');
    if (!hasOrderer) role = 'orderer';
    myCode = c;
    room.members[socket.id] = { role, name: name || (role === 'orderer' ? '点菜者' : '做饭者') };
    room.presence[role] = true;
    socket.join(c);
    socket.emit('roomJoined', { code: c, role, room: publicRoom(room) });
    // 通知房间内其他人
    socket.to(c).emit('peerJoined', { role, presence: room.presence });
    io.to(c).emit('presence', room.presence);
    saveRooms();
  });

  socket.on('addDish', ({ code, dishId } = {}) => {
    const room = rooms[(code || '').toUpperCase()];
    if (!room) return;
    const dish = (DISHES.dishes || []).find(x => x.id === dishId);
    if (!dish) return;
    const item = {
      itemId: 'i' + Date.now() + Math.floor(Math.random() * 1000),
      dishId,
      name: dish.name,
      emoji: dish.emoji,
      category: dish.category,
      flavors: dish.flavors,
      time: dish.time,
      addedBy: room.members[socket.id] ? room.members[socket.id].role : 'orderer',
      addedAt: Date.now(),
      status: 'todo', // todo | cooking | done
    };
    room.menu.push(item);
    io.to(code.toUpperCase()).emit('menuUpdated', { menu: room.menu });
    saveRooms();
  });

  socket.on('removeDish', ({ code, itemId } = {}) => {
    const room = rooms[(code || '').toUpperCase()];
    if (!room) return;
    room.menu = room.menu.filter(i => i.itemId !== itemId);
    io.to(code.toUpperCase()).emit('menuUpdated', { menu: room.menu });
    saveRooms();
  });

  socket.on('setStatus', ({ code, itemId, status } = {}) => {
    const room = rooms[(code || '').toUpperCase()];
    if (!room) return;
    const item = room.menu.find(i => i.itemId === itemId);
    if (!item) return;
    item.status = status; // todo | cooking | done
    io.to(code.toUpperCase()).emit('menuUpdated', { menu: room.menu });
    saveRooms();
  });

  socket.on('clearMenu', ({ code } = {}) => {
    const room = rooms[(code || '').toUpperCase()];
    if (!room) return;
    room.menu = [];
    io.to(code.toUpperCase()).emit('menuUpdated', { menu: room.menu });
    saveRooms();
  });

  socket.on('typingDish', ({ code, name } = {}) => {
    const c = (code || '').toUpperCase();
    socket.to(c).emit('peerTyping', { name: name || '对方' });
  });

  socket.on('disconnect', () => {
    if (myCode && rooms[myCode]) {
      const room = rooms[myCode];
      const me = room.members[socket.id];
      if (me) {
        room.presence[me.role] = false;
        delete room.members[socket.id];
        io.to(myCode).emit('presence', room.presence);
        socket.to(myCode).emit('peerLeft', { role: me.role });
      }
      // 房间空了且较旧则清理（保留 6 小时内的）
      if (Object.keys(room.members).length === 0 && Date.now() - room.createdAt > 6 * 3600 * 1000) {
        delete rooms[myCode];
      }
      saveRooms();
    }
  });
});

loadRooms();
server.listen(PORT, () => {
  console.log(`[今天吃什么] 服务已启动: http://localhost:${PORT}`);
});
