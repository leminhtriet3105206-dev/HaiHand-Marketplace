// ============================================================================
// Cụm chức năng: Tin nhắn & chat hỗ trợ
// Khởi tạo Socket.IO: xác thực JWT khi kết nối, phòng theo người dùng, sự kiện chat/thông báo realtime.
// ============================================================================
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Message = require('../models/Message');
const { JWT_SECRET } = require('../utils/b2c');

function extractSocketToken(socket) {
  const authToken = socket.handshake?.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }
  const headerAuth = socket.handshake?.headers?.authorization;
  if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
    return headerAuth.split(' ')[1].trim();
  }
  return '';
}

/**
 * Khởi tạo Socket.IO tập trung (duy nhất 1 khối connection trên toàn hệ thống):
 * - Xác thực JWT khi handshake (`socket.handshake.auth.token`)
 * - Join room cá nhân `user:<userId>` (và `user_<userId>` cho notificationService)
 * - Quản lý trạng thái online đa tab qua `Map<userId, Set<socketId>>`
 * - Bỏ hoàn toàn `addUser` và `sendMessage` client->server để chống giả mạo & trùng lặp
 */
/** C4: danh sách người đã từng nhắn tin với userId (chỉ họ mới thấy trạng thái online). */
async function loadContactIds(userId) {
  try {
    const oid = new mongoose.Types.ObjectId(String(userId));
    const [sent, received] = await Promise.all([
      Message.distinct('receiver', { sender: oid }),
      Message.distinct('sender', { receiver: oid })
    ]);
    return new Set([...(sent || []), ...(received || [])].filter(Boolean).map(String));
  } catch (e) {
    return new Set();
  }
}

function hasBlocked(user, otherId) {
  return Boolean(user && Array.isArray(user.blockedUsers) && user.blockedUsers.some((id) => String(id) === String(otherId)));
}

function initSocket(io) {
  const onlineMap = new Map(); // Map<userId, Set<socketId>>

  const getOnlineUserIds = () => Array.from(onlineMap.keys());
  const isUserOnline = (userId) => onlineMap.has(String(userId));
  const getUserSockets = (userId) => {
    const set = onlineMap.get(String(userId));
    if (!set) return [];
    return Array.from(set).map((socketId) => ({ userId: String(userId), socketId }));
  };

  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket);
      if (!token || token === 'undefined' || token === 'null') {
        return next(new Error('UNAUTHORIZED: Thiếu token xác thực'));
      }

      let decoded;
      try {
        decoded = jwt.verify(token, JWT_SECRET);
      } catch (err) {
        return next(new Error('UNAUTHORIZED: Token không hợp lệ hoặc đã hết hạn'));
      }

      if (decoded.type === 'refresh') {
        return next(new Error('UNAUTHORIZED: Không thể dùng refresh token'));
      }

      // A4: token Ví HaiPay không dùng được cho kết nối realtime của marketplace
      if (decoded.sessionType === 'HAIPAY_WALLET' || decoded.aud === 'haipay') {
        return next(new Error('UNAUTHORIZED: Phiên Ví HaiPay không dùng được cho kết nối này'));
      }

      const userId = decoded.id || decoded._id;
      if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) {
        return next(new Error('UNAUTHORIZED: Token không hợp lệ'));
      }

      const user = await User.findById(userId).select('-password');
      if (!user) {
        return next(new Error('UNAUTHORIZED: Không tìm thấy người dùng'));
      }
      if (user.isDeleted) {
        return next(new Error('FORBIDDEN: Tài khoản đã bị xóa'));
      }
      const isLocked = user.isBanned || (user.status === 'locked' && (!user.lockedUntil || new Date(user.lockedUntil) > new Date()));
      if (isLocked) {
        return next(new Error('FORBIDDEN: Tài khoản đã bị khóa'));
      }
      // C6: token đã bị thu hồi (đổi mật khẩu / khóa / đổi quyền)
      const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 0;
      if (typeof user.tokenVersion === 'number' && tokenTv !== user.tokenVersion) {
        return next(new Error('UNAUTHORIZED: Phiên đăng nhập đã hết hạn'));
      }

      socket.data.userId = user._id.toString();
      socket.data.user = user;
      return next();
    } catch (err) {
      return next(new Error('UNAUTHORIZED: Lỗi xác thực Socket'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    if (!userId) {
      socket.disconnect(true);
      return;
    }

    socket.join(`user:${userId}`);
    socket.join(`user_${userId}`);

    if (socket.data.user?.role === 'Admin') {
      socket.join('admin_system_room');
    }

    let socketSet = onlineMap.get(userId);
    const wasOffline = !socketSet || socketSet.size === 0;
    if (!socketSet) {
      socketSet = new Set();
      onlineMap.set(userId, socketSet);
    }
    socketSet.add(socket.id);

    // C4: trạng thái online chỉ chia sẻ giữa những người đã từng nhắn tin với nhau
    let contacts = new Set();
    const visibleOnline = () => getOnlineUserIds().filter((id) => contacts.has(id));
    const toContacts = (event, payload) => {
      contacts.forEach((id) => { if (isUserOnline(id)) io.to(`user:${id}`).emit(event, payload); });
    };
    socket.data.contactsReady = loadContactIds(userId).then((loaded) => {
      contacts = loaded;
      socket.data.contacts = loaded;
      if (socket.disconnected) return;
      socket.emit('presence:sync', { onlineUserIds: visibleOnline() });
      if (wasOffline) {
        toContacts('presence:update', { userId, online: true });
      }
      // Tương thích ngược (không lộ socketId), cũng chỉ trong danh bạ
      socket.emit('getUsers', visibleOnline().map((id) => ({ userId: id })));
    });

    socket.on('join_admin_room', () => {
      if (socket.data.user?.role === 'Admin') {
        socket.join('admin_system_room');
      }
    });

    // C4: không gửi "đang nhập" tới người đã chặn mình (hoặc người mình đã chặn)
    const relayTyping = async (toUserId, isTyping) => {
      if (!toUserId || !mongoose.Types.ObjectId.isValid(String(toUserId)) || String(toUserId) === userId) return;
      try {
        const target = await User.findById(String(toUserId)).select('blockedUsers').lean();
        if (!target || hasBlocked(target, userId) || hasBlocked(socket.data.user, toUserId)) return;
        io.to(`user:${toUserId}`).emit('typing:update', { userId, isTyping });
      } catch (e) { /* bỏ qua */ }
    };
    socket.on('typing:start', ({ toUserId } = {}) => relayTyping(toUserId, true));
    socket.on('typing:stop', ({ toUserId } = {}) => relayTyping(toUserId, false));

    socket.on('disconnect', async () => {
      const currentSet = onlineMap.get(userId);
      if (currentSet) {
        currentSet.delete(socket.id);
        if (currentSet.size === 0) {
          onlineMap.delete(userId);
          const lastActive = new Date();
          try {
            await User.findByIdAndUpdate(userId, { lastActive });
          } catch (e) { }
          toContacts('presence:update', { userId, online: false, lastActive });
        }
      }
    });
  });

  return {
    getOnlineUserIds,
    isUserOnline,
    getUserSockets
  };
}

module.exports = {
  initSocket,
  extractSocketToken,
  loadContactIds
};
