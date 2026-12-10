const express = require("express");
const router = express.Router();
const { updateMaterialField } = require("../services/materialService");

// 일괄 수정 라우트
router.put("/bulk-update", async (req, res) => {
    const { field, value, selectedRows, businessLocation, department } = req.body;
    const allowedFields = { name: 100, specification: 100, material_code: 50, location: 50, category: 50, sub_category: 50, manufacturer: 50, unit: 20, price: null, big_category: 50, appropriate: null };
    if (!Object.prototype.hasOwnProperty.call(allowedFields, field)) return res.status(400).json({ error: '수정할 수 없는 필드입니다.' });
    if (allowedFields[field] === null) {
      if (!Number.isSafeInteger(Number(value)) || Number(value) < 0 || Number(value) > 2147483647 || value === null || value === '') return res.status(400).json({ error: '숫자 값을 확인해 주세요.' });
    } else if (typeof value !== 'string' || value.length > allowedFields[field] || (field === 'name' && !value.trim())) return res.status(400).json({ error: '입력 내용을 확인해 주세요.' });
    if (!field || value === undefined || !Array.isArray(selectedRows) || selectedRows.length === 0 || !businessLocation || !department) {
        return res.status(400).json({ error: "필드, 값, 선택 행, 사업소, 부서를 모두 입력하세요." });
    }
    try {
        for (const material_id of selectedRows) {
            await updateMaterialField(material_id, field, value, businessLocation, department);
        }
        res.json({ success: true });
    } catch (error) {
        console.error("일괄 수정 오류:", error);
        res.status(500).json({ error: "일괄 수정 중 오류 발생" });
    }
});

module.exports = router; 
