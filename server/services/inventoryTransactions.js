const { createModels, ApiMainProduct } = require('../models/material');
const { locationVariants, error } = require('./businessLocation');
function quantity(value, allowZero = false) {
  if (!((typeof value === 'number') || (typeof value === 'string' && /^\d+$/.test(value)))) throw error('수량은 정수로 입력해 주세요.');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < (allowZero ? 0 : 1) || number > 2147483647) throw error('수량 범위를 확인해 주세요.');
  return number;
}
function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) throw error('날짜 형식을 확인해 주세요.');
  const day = value.slice(0, 10);
  const date = new Date(day + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) throw error('유효한 날짜를 입력해 주세요.');
  if (value.length === 10) return day;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) throw error('유효한 날짜를 입력해 주세요.');
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(timestamp);
}
async function withInventoryTransaction(site, department, ids, action) {
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 50)) throw error('자재 ID를 확인해 주세요.');
  const models = createModels(site, department);
  return models.Input.sequelize.transaction({ isolationLevel: 'READ COMMITTED' }, async transaction => {
    const gwWhere = material_id => ({ material_id, business_location: locationVariants(site), department });
    const purchasePrices = new Map();
    // Lock stable parent records in a fixed order before reading aggregates.
    for (const material_id of [...new Set(ids)].sort()) {
      const product = await models.Product.findOne({ where: { material_id }, transaction, lock: transaction.LOCK.UPDATE });
      const api = await ApiMainProduct.findAll({ where: gwWhere(material_id), order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE });
      if (product) purchasePrices.set(material_id, product.price);
      if (!product && !api.length) throw error('해당 사업소·부서의 자재를 찾을 수 없습니다.', 404);
    }
    const context = { ...models, ApiMainProduct, transaction, gwWhere, purchasePrices };
    const result = await action(context);
    for (const material_id of [...new Set(ids)]) {
      const local = Number(await models.Input.sum('quantity', { where: { material_id }, transaction }) || 0);
      const groupware = Number(await ApiMainProduct.sum('quantity', { where: gwWhere(material_id), transaction }) || 0);
      const output = Number(await models.Output.sum('quantity', { where: { material_id }, transaction }) || 0);
      if (output > local + groupware) throw error('재고를 초과합니다. 입출고 수량을 다시 확인해 주세요.', 409);
    }
    return result;
  });
}
async function assertOutputDate(context, material_id, date) {
  const { Input, ApiMainProduct, transaction, gwWhere } = context;
  const dates = [await Input.min('date', { where: { material_id }, transaction }), await ApiMainProduct.min('date', { where: gwWhere(material_id), transaction })].filter(Boolean).map(value => new Date(value).getTime());
  if (!dates.length || new Date(date + 'T23:59:59').getTime() < Math.min(...dates)) throw error('출고일은 최초 입고일보다 빠를 수 없습니다.');
}
module.exports = { quantity, dateValue, withInventoryTransaction, assertOutputDate };
