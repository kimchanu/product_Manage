const bcrypt = require('bcrypt');
const crypto = require('crypto');
async function ensurePasswordStorage(db) {
  const [rows] = await db.query("SELECT CHARACTER_MAXIMUM_LENGTH AS capacity FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password'");
  if (!rows.length || Number(rows[0].capacity) < 60) throw Object.assign(new Error('비밀번호 저장 컬럼을 VARCHAR(255) 이상으로 준비한 후 다시 시도해 주세요. 기존 비밀번호는 변경하지 않았습니다.'), { status: 503 });
}
const isHash = value => typeof value === 'string' && /^\$2[aby]\$\d{2}\$/.test(value);
function validPassword(value) {
  return typeof value === 'string' && value.length >= 4 && Buffer.byteLength(value, 'utf8') <= 72;
}
async function hashPassword(value, legacy = false) {
  if (!(legacy ? typeof value === 'string' && value.length > 0 && Buffer.byteLength(value, 'utf8') <= 72 : validPassword(value))) throw Object.assign(new Error('비밀번호는 4자 이상, UTF-8 기준 72바이트 이하로 입력해 주세요.'), { status: 400 });
  return bcrypt.hash(value, 12);
}
async function verifyPassword(value, stored) {
  if (typeof value !== 'string' || typeof stored !== 'string' || !value || Buffer.byteLength(value, 'utf8') > 72) return false;
  if (isHash(stored)) return bcrypt.compare(value, stored);
  const left = crypto.createHash('sha256').update(value).digest();
  const right = crypto.createHash('sha256').update(stored).digest();
  return crypto.timingSafeEqual(left, right);
}
module.exports = { validPassword, hashPassword, verifyPassword, isHash, ensurePasswordStorage };
