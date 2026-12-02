// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Khởi tạo Firebase Admin (xác minh số điện thoại cho HaiPay).
// ============================================================================
/**
 * A4: xác minh Firebase ID token phía server.
 *
 * Cấu hình (một trong hai cách):
 * - FIREBASE_SERVICE_ACCOUNT_JSON: nội dung JSON của service account (một dòng), hoặc
 * - FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY (\n được viết dạng "\\n").
 * Chưa cấu hình -> isFirebaseConfigured() = false, route trả 503 (không bỏ qua xác minh).
 */
let cachedAuth = null;

function readServiceAccount() {
  const json = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (json) {
    try {
      const parsed = JSON.parse(json);
      return {
        projectId: parsed.project_id || parsed.projectId,
        clientEmail: parsed.client_email || parsed.clientEmail,
        privateKey: String(parsed.private_key || parsed.privateKey || '').replace(/\\n/g, '\n')
      };
    } catch {
      return null;
    }
  }
  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (!projectId || !clientEmail || !privateKey) return null;
  return { projectId, clientEmail, privateKey };
}

function isFirebaseConfigured() {
  const sa = readServiceAccount();
  return Boolean(sa && sa.projectId && sa.clientEmail && sa.privateKey);
}

function getFirebaseAuth() {
  if (cachedAuth) return cachedAuth;
  const sa = readServiceAccount();
  if (!sa) return null;
  const admin = require('firebase-admin');
  const app = admin.apps.find((a) => a && a.name === 'haihand-haipay')
    || admin.initializeApp({ credential: admin.credential.cert(sa), projectId: sa.projectId }, 'haihand-haipay');
  cachedAuth = app.auth();
  return cachedAuth;
}

/** Trả về token đã xác minh ({ uid, phone_number, ... }) hoặc ném lỗi. */
async function verifyFirebaseIdToken(idToken) {
  const auth = getFirebaseAuth();
  if (!auth) {
    const err = new Error('Firebase chưa được cấu hình trên máy chủ');
    err.code = 'FIREBASE_NOT_CONFIGURED';
    throw err;
  }
  return auth.verifyIdToken(idToken, true);
}

module.exports = { isFirebaseConfigured, verifyFirebaseIdToken };
