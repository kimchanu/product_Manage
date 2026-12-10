const { locationCode, departments, assertWriteScope, error } = require('../services/businessLocation');
const { resolveTables } = require('../services/materialTables');
const readPosts = new Set(['/api/materials', '/api/statistics/input', '/api/statistics/output', '/api/statement', '/api/statement/all-part-monthly', '/api/statement/yearly-trend', '/api/yearlyStatement', '/api/upload/check-tables']);
function createInventoryAccess(db) {
  return async (req, res, next) => {
    try {
      const path = req.originalUrl.split('?')[0].replace(/\/$/, '');
      const read = req.method === 'GET' || (req.method === 'POST' && readPosts.has(path));
      const payload = req.method === 'GET' ? req.query : req.body;
      const requested = [payload.businessLocation, payload.business_location].filter(value => value !== undefined);
      if (requested.some(value => !locationCode(value)) || new Set(requested.map(locationCode)).size > 1) throw error('사업소 정보가 올바르지 않습니다.');
      const site = locationCode(requested[0] || req.user.business_location);
      const department = payload.department || (read ? undefined : req.user.department);
      if (!site || (department && !departments.includes(department))) throw error('사업소와 부서를 선택해 주세요.');
      if (!read) assertWriteScope(req.user, site, department, path.startsWith('/api/upload') || path.includes('/manual') || path.endsWith('/bulk-update'));
      payload.businessLocation = site;
      payload.business_location = site;
      if (department) payload.department = department;
      if (!read) {
        payload.user_id = req.user.full_name;
        payload.username = req.user.full_name;
        if (Array.isArray(payload.updates)) payload.updates.forEach(item => { item.user_id = req.user.full_name; });
      }
      for (const part of department ? [department] : departments) await resolveTables(db, site, part);
      next();
    } catch (err) {
      res.status(err.status || 500).json({ message: err.status ? err.message : '사업소 테이블 정보를 확인하지 못했습니다.' });
    }
  };
}
module.exports = { createInventoryAccess };
