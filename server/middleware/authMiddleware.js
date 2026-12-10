const jwt = require('jsonwebtoken');
const db = require('../db');
const { getJwtSecret } = require('../config/jwtSecret');
const { isGlobalAdmin } = require('../services/businessLocation');

module.exports = async (req, res, next) => {
  if (req.authenticatedUserLoaded) return next();
  const match = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
  if (!match) return res.status(401).json({ message: '로그인이 필요합니다.' });
  let decoded;
  try { decoded = jwt.verify(match[1], getJwtSecret(), { algorithms: ['HS256'] }); }
  catch (_) { return res.status(401).json({ message: '로그인이 만료되었습니다. 다시 로그인해 주세요.' }); }
  if (!Number.isSafeInteger(Number(decoded.user_id)) || Number(decoded.user_id) <= 0) return res.status(401).json({ message: '유효하지 않은 계정입니다.' });
  try {
    const [rows] = await db.query('SELECT id, full_name, business_location, department, COALESCE(is_admin, 0) AS is_admin FROM users WHERE id = ? LIMIT 1', [decoded.user_id]);
    if (!rows.length) return res.status(401).json({ message: '사용할 수 없는 계정입니다.' });
    const user = rows[0];
    req.user = { user_id: user.id, full_name: user.full_name, business_location: user.business_location, department: user.department, admin: user.is_admin };
    req.user.global_admin = isGlobalAdmin(req.user);
    req.authenticatedUserLoaded = true;
    next();
  } catch (_) { res.status(503).json({ message: '계정 권한을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.' }); }
};
