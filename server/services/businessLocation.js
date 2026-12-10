const names = { GK: 'GK사업소', CM: '천마사업소', ES: '을숙도사업소', KN: '강남사업소', SW: '수원사업소' };
const departments = ['ITS', '시설', '기전'];
function locationCode(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.toUpperCase() === 'GN' || text === '강남순환사업소') return 'KN';
  return Object.keys(names).find(code => code === text.toUpperCase() || names[code] === text) || '';
}
const locationName = value => names[locationCode(value)] || '';
const locationVariants = value => {
  const code = locationCode(value);
  return code ? [code, names[code], ...(code === 'KN' ? ['GN', '강남순환사업소'] : [])] : [];
};
const error = (message, status = 400) => Object.assign(new Error(message), { status });
const isAdmin = user => Number(user?.admin || 0) >= 1;
// Global access is an explicit deployment setting, never a self-selected account field.
const isGlobalAdmin = user => isAdmin(user) && (process.env.GLOBAL_ADMIN_USER_IDS || '').split(',').map(id => id.trim()).filter(Boolean).includes(String(user.user_id));
function assertWriteScope(user, site, department, adminOnly = false) {
  if (!user?.user_id) throw error('로그인이 필요합니다.', 401);
  if (!locationCode(site) || (department && !departments.includes(department))) throw error('사업소와 부서를 확인해 주세요.');
  if (adminOnly && !isAdmin(user)) throw error('관리자 권한이 필요합니다.', 403);
  if (isGlobalAdmin(user)) return;
  if (locationCode(user.business_location) !== locationCode(site)) throw error('다른 사업소의 자료를 수정할 수 없습니다.', 403);
  if (!isAdmin(user) && (!department || user.department !== department)) throw error('본인 부서의 자료만 수정할 수 있습니다.', 403);
}
module.exports = { names, departments, locationCode, locationName, locationVariants, error, isAdmin, isGlobalAdmin, assertWriteScope };
