const express = require('express');
const { yearValue, fail } = require('../services/fundingImport');

function allowed(user, source) {
  return Number(user?.admin || 0) >= 1 || ([source.businessLocation, source.locationCode].includes(user?.business_location) && source.department === user?.department);
}
function validateBudgets(body) {
  if (!['supply', 'total'].includes(body.basis) || !body.budgets || typeof body.budgets !== 'object' || Array.isArray(body.budgets)) fail(400, '예산 형식을 확인해 주세요.');
  const entries = Object.entries(body.budgets);
  if (entries.length > 100) fail(400, '예산 항목은 100개까지 등록할 수 있습니다.');
  for (const [key, amount] of entries) {
    if (!key.trim() || key.length > 100 || ['__proto__', 'constructor', 'prototype'].includes(key) || !Number.isSafeInteger(amount) || amount < 0 || amount > 1e12) fail(400, '예산은 0 이상의 정수 원 단위로 입력해 주세요.');
  }
  return { budgets: Object.fromEntries(entries), basis: body.basis };
}
function createFundingRouter({ authenticate, sources, store, scan }) {
  const router = express.Router();
  router.use(authenticate);
  router.get('/sources', (req, res) => res.json({ sources: sources.filter(source => allowed(req.user, source)).map(({ id, businessLocation, department, basePath }) => ({ id, businessLocation, department, pathTemplate: `${basePath}/{year}년` })) }));
  router.use('/:sourceId/:year', (req, res, next) => {
    try {
      const source = sources.find(item => item.id === req.params.sourceId);
      if (!source || !allowed(req.user, source)) fail(403, '해당 사업소·부서의 자료 조회 권한이 없습니다.');
      req.funding = { source, year: yearValue(req.params.year) };
      next();
    } catch (error) { next(error); }
  });
  router.get('/:sourceId/:year', async (req, res, next) => {
    try { res.json(await store.read(req.funding.source.id, req.funding.year)); } catch (error) { next(error); }
  });
  const admin = (req, res, next) => Number(req.user.admin || 0) >= 1 ? next() : res.status(403).json({ message: '자료 반영·예산 설정은 관리자만 가능합니다.' });
  router.post('/:sourceId/:year/preview', admin, async (req, res, next) => {
    try {
      const { source, year } = req.funding;
      const current = await store.read(source.id, year);
      const preview = await scan(source, year);
      res.json({ ...preview, version: current.version, previousCount: current.snapshot?.rows.length || 0,
        removedFiles: (current.snapshot?.files || []).filter(file => !preview.files.some(nextFile => nextFile.name === file.name)).map(file => file.name),
        unchanged: current.snapshot?.fingerprint === preview.fingerprint });
    } catch (error) { next(error); }
  });
  router.post('/:sourceId/:year/import', admin, async (req, res, next) => {
    try {
      const { source, year } = req.funding;
      if (!Number.isInteger(req.body.version) || typeof req.body.fingerprint !== 'string') fail(400, '먼저 가져오기 검토를 실행해 주세요.');
      const snapshot = await scan(source, year);
      if (!snapshot.canImport) fail(422, snapshot.errors.join('\n'));
      if (snapshot.fingerprint !== req.body.fingerprint) fail(409, '검토 이후 원본 파일이 변경되었습니다. 다시 검토해 주세요.');
      if (JSON.stringify(snapshot).length > 8 * 1024 * 1024) fail(422, '한 번에 반영할 수 있는 자료 크기를 초과했습니다.');
      res.json(await store.update(source.id, year, req.body.version, req.user.user_id || req.user.id, { snapshot }));
    } catch (error) { next(error); }
  });
  router.put('/:sourceId/:year/budgets', admin, async (req, res, next) => {
    try {
      if (!Number.isInteger(req.body.version)) fail(400, '예산을 다시 조회해 주세요.');
      res.json(await store.update(req.funding.source.id, req.funding.year, req.body.version, req.user.user_id || req.user.id, validateBudgets(req.body)));
    } catch (error) { next(error); }
  });
  router.use((error, req, res, next) => {
    if (!error.status) console.error('Funding request failed:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : '소요자금 자료를 처리하지 못했습니다. 서버 연결을 확인해 주세요.' });
  });
  return router;
}
module.exports = { createFundingRouter, allowed, validateBudgets };
