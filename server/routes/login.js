const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../db"); // 데이터베이스 연결 모듈
const router = express.Router();
const { verifyPassword, hashPassword, isHash, ensurePasswordStorage } = require('../services/passwords');
const { getJwtSecret } = require('../config/jwtSecret');
const { isGlobalAdmin } = require('../services/businessLocation');

router.post("/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "이메일과 비밀번호를 입력해주세요." });
  }

  try {
    // ✅ MySQL에서 사용자 정보 조회
    const [rows] = await db.query("SELECT * FROM users WHERE username = ?", [email]);

    if (rows.length === 0) {
      return res.status(400).json({ message: "아이디 또는 비밀번호가 잘못되었습니다." });
    }

    const user = rows[0];

    // ✅ 비밀번호 비교 (일반 문자열 비교)
    if (!(await verifyPassword(password, user.password))) {
      return res.status(400).json({ message: "아이디 또는 비밀번호가 잘못되었습니다." });
    }

    if (!isHash(user.password)) {
      await ensurePasswordStorage(db);
      const hashed = await hashPassword(password, true);
      const [updated] = await db.query('UPDATE users SET password = ? WHERE id = ? AND BINARY password = ?', [hashed, user.id, user.password]);
      if (!updated.affectedRows) return res.status(409).json({ message: '계정 정보가 변경되었습니다. 다시 로그인해 주세요.' });
    }
    // Existing plaintext passwords migrate only after successful verification.
    const authToken = jwt.sign(
      { user_id: user.id, full_name: user.full_name, business_location: user.business_location, department: user.department, admin: user.is_admin, global_admin: isGlobalAdmin({ user_id: user.id, admin: user.is_admin }) },
      getJwtSecret(),
      { expiresIn: "24h" }
    );

    res.json({ message: "로그인 성공!", authToken });
  } catch (err) {
    console.error('Login failed:', err.code || err.name);
    res.status(err.status || 500).json({ message: err.status ? err.message : '서버 오류! 다시 시도해주세요.' });
  }
});

module.exports = router;
