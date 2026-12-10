const express = require('express');
const { assertPeriodUnlocked } = require('../services/statementApprovalService');
const { quantity, dateValue, withInventoryTransaction, assertOutputDate } = require('../services/inventoryTransactions');
const { error } = require('../services/businessLocation');
const router = express.Router();
const period = (site, department, date, actionLabel) => assertPeriodUnlocked({ businessLocation: site, department, date, actionLabel });
const respondError = (res, err) => res.status(err.status || 400).json({ message: err.status ? err.message : '출고 처리에 실패했습니다. 자료를 새로고침해 주세요.' });

router.post('/', async (req, res) => {
  try {
    const { materials, comment, department, business_location, user_id } = req.body;
    const date = dateValue(req.body.date);
    if (!Array.isArray(materials) || !materials.length || materials.length > 1000 || !comment) throw error('출고 자재와 사용처를 확인해 주세요.');
    const totals = new Map();
    for (const row of materials) totals.set(row.material_id, quantity((totals.get(row.material_id) || 0) + quantity(row.outputQty)));
    await withInventoryTransaction(business_location, department, [...totals.keys()], async context => {
      await period(business_location, department, date, '등록');
      for (const [material_id, amount] of totals) {
        await assertOutputDate(context, material_id, date);
        await context.Output.create({ material_id, quantity: amount, comment, date, department, business_location, user_id }, { transaction: context.transaction });
      }
    });
    res.json({ message: '출고가 성공적으로 저장되었습니다.' });
  } catch (err) { respondError(res, err); }
});

router.put('/batch-update', async (req, res) => {
  try {
    const { updates, business_location, department, user_id } = req.body;
    if (!Array.isArray(updates) || !updates.length || updates.length > 1000) throw error('수정할 출고 내역을 확인해 주세요.');
    if (new Set(updates.map(row => String(row.id))).size !== updates.length) throw error('같은 출고 내역이 중복되었습니다.');
    await withInventoryTransaction(business_location, department, updates.map(row => row.material_id), async context => {
      for (const row of updates) {
        const date = dateValue(row.output_date);
        const amount = quantity(row.quantity);
        const where = { id: row.id, material_id: row.material_id };
        const existing = await context.Output.findOne({ where, transaction: context.transaction });
        if (!existing) throw error('수정할 출고 내역을 찾을 수 없습니다.', 404);
        await period(business_location, department, existing.date, '수정');
        await period(business_location, department, date, '수정');
        await assertOutputDate(context, row.material_id, date);
        await context.Output.update({ date, quantity: amount, user_id, comment: row.comment || null }, { where, transaction: context.transaction });
      }
    });
    res.json({ message: '일괄 수정이 완료되었습니다.' });
  } catch (err) { respondError(res, err); }
});

router.put('/:material_id/:id', async (req, res) => {
  try {
    const { material_id, id } = req.params;
    const { department, business_location, user_id, comment } = req.body;
    const date = dateValue(req.body.output_date);
    const amount = quantity(req.body.output_quantity);
    await withInventoryTransaction(business_location, department, [material_id], async context => {
      const where = { id, material_id };
      const existing = await context.Output.findOne({ where, transaction: context.transaction });
      if (!existing) throw error('수정할 출고 내역을 찾을 수 없습니다.', 404);
      await period(business_location, department, existing.date, '수정');
      await period(business_location, department, date, '수정');
      await assertOutputDate(context, material_id, date);
      await context.Output.update({ date, quantity: amount, user_id, comment: comment || null }, { where, transaction: context.transaction });
    });
    res.json({ message: '출고 정보가 수정되었습니다.' });
  } catch (err) { respondError(res, err); }
});

router.delete('/:material_id/:id', async (req, res) => {
  try {
    const { material_id, id } = req.params;
    const { business_location, department } = req.body;
    await withInventoryTransaction(business_location, department, [material_id], async context => {
      const where = { material_id, id };
      const existing = await context.Output.findOne({ where, transaction: context.transaction });
      if (!existing) throw error('출고 내역을 찾을 수 없습니다.', 404);
      await period(business_location, department, existing.date, '삭제');
      await context.Output.destroy({ where, transaction: context.transaction });
    });
    res.json({ message: '출고 기록이 삭제되었습니다.' });
  } catch (err) { respondError(res, err); }
});

router.post('/split/:material_id/:id', async (req, res) => {
  try {
    const { material_id, id } = req.params;
    const { business_location, department, splits, user_id } = req.body;
    if (!Array.isArray(splits) || !splits.length || splits.length > 1000) throw error('분할 내역을 확인해 주세요.');
    const rows = splits.map(row => ({ date: dateValue(row.date), quantity: quantity(row.quantity) }));
    let originalQuantity;
    await withInventoryTransaction(business_location, department, [material_id], async context => {
      const where = { id, material_id };
      const existing = await context.Output.findOne({ where, transaction: context.transaction });
      if (!existing) throw error('출고 내역을 찾을 수 없습니다.', 404);
      originalQuantity = Number(existing.quantity);
      if (rows.reduce((sum, row) => sum + row.quantity, 0) !== originalQuantity) throw error('분할 수량 합계가 원래 수량과 일치하지 않습니다.');
      await period(business_location, department, existing.date, '분할');
      await context.Output.destroy({ where, transaction: context.transaction });
      for (const row of rows) {
        await period(business_location, department, row.date, '분할');
        await assertOutputDate(context, material_id, row.date);
        await context.Output.create({ ...row, material_id, comment: existing.comment, business_location, department, user_id }, { transaction: context.transaction });
      }
    });
    res.json({ message: '출고 기록이 분할되었습니다.', originalQuantity, splitCount: rows.length, splits: rows });
  } catch (err) { respondError(res, err); }
});
module.exports = router;
