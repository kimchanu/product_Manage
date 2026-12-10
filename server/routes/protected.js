const express = require('express');
const router = express.Router();
router.get('/protected', require('../middleware/authMiddleware'), (req, res) => {
  res.json({ message: '보호된 페이지 접근 성공!', user: req.user });
});
module.exports = router;
