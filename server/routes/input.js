const express = require('express');
const router = express.Router();
const { createModels } = require('../models/material');
const sequelize = require('../db/sequelize');
const authMiddleware = require('../middleware/authMiddleware');
const { v4: uuidv4 } = require('uuid');
const { assertPeriodUnlocked } = require('../services/statementApprovalService');
const { quantity, dateValue, withInventoryTransaction, assertOutputDate } = require('../services/inventoryTransactions');
const { error } = require('../services/businessLocation');
const period = (site, department, date, actionLabel) => assertPeriodUnlocked({ businessLocation: site, department, date, actionLabel });
const respondError = (res, err) => res.status(err.status || 400).json({ message: err.status ? err.message : '입고 처리에 실패했습니다. 자료를 새로고침해 주세요.' });

router.post('/', async (req, res) => {
  try {
    const { materials, comment, department, business_location, user_id } = req.body;
    const date = dateValue(req.body.date);
    if (!Array.isArray(materials) || !materials.length || materials.length > 1000 || !comment) throw error('입고 자재와 내용을 확인해 주세요.');
    await withInventoryTransaction(business_location, department, materials.map(row => row.material_id), async context => {
      await period(business_location, department, date, '등록');
      for (const row of materials) await context.Input.create({ material_id: row.material_id, quantity: quantity(row.inputQty), date, comment, department, business_location, user_id }, { transaction: context.transaction });
    });
    res.json({ message: '입고가 성공적으로 저장되었습니다.' });
  } catch (err) { respondError(res, err); }
});

async function changeInput(req, remove) {
  const { material_id, id } = req.params;
  const { business_location, department, user_id, comment } = req.body;
  const date = remove ? null : dateValue(req.body.input_date);
  const amount = remove ? null : quantity(req.body.input_quantity, true);
  await withInventoryTransaction(business_location, department, [material_id], async context => {
    const groupware = id.startsWith('gw_');
    const Model = groupware ? context.ApiMainProduct : context.Input;
    const where = groupware ? { id: id.slice(3), ...context.gwWhere(material_id) } : { id, material_id };
    const existing = await Model.findOne({ where, transaction: context.transaction });
    if (!existing) throw error('해당 사업소·부서의 입고 내역을 찾을 수 없습니다.', 404);
    await period(business_location, department, existing.date, remove ? '삭제' : '수정');
    if (remove) await Model.destroy({ where, transaction: context.transaction });
    else {
      await period(business_location, department, date, '수정');
      await Model.update({ date, quantity: amount, user_id, comment: comment || null }, { where, transaction: context.transaction });
    }
    const firstOutput = await context.Output.min('date', { where: { material_id }, transaction: context.transaction });
    if (firstOutput) {
      const d = new Date(firstOutput);
      const dateString = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
      await assertOutputDate(context, material_id, dateString);
    }
  });
}
router.put('/:material_id/:id', async (req, res) => {
  try { await changeInput(req, false); res.json({ message: '입고 정보가 수정되었습니다.' }); }
  catch (err) { respondError(res, err); }
});
router.delete('/:material_id/:id', async (req, res) => {
  try { await changeInput(req, true); res.json({ message: '입고 기록이 삭제되었습니다.' }); }
  catch (err) { respondError(res, err); }
});
router.get("/manual", (req, res) => {
    res.json({ message: "수동 입고 API 엔드포인트가 정상적으로 등록되었습니다." });
});

// 수동 입고 저장 API
router.post("/manual", authMiddleware, async (req, res) => {
    const { items, type } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({
            success: false,
            message: "입고 자재 목록이 비어있습니다."
        });
    }

    if (type !== 'manual_input') {
        return res.status(400).json({
            success: false,
            message: "잘못된 요청 타입입니다."
        });
    }

    // JWT 토큰에서 사용자 정보 가져오기
    const user = req.user;

    // 기본값 설정
    const { department = "ITS", business_location, date } = req.body;

    // 사업소명을 코드로 변환 (요청에서 받은 사업소가 있으면 사용, 없으면 JWT에서 가져옴)
    let business_location_code = "";
    if (business_location) {
        business_location_code = business_location; // 이미 코드로 전달됨
    } else {
        // JWT에서 사업소명을 코드로 변환
        switch (user.business_location) {
            case "GK사업소":
                business_location_code = "GK";
                break;
            case "천마사업소":
                business_location_code = "CM";
                break;
            case "을숙도사업소":
                business_location_code = "ES";
                break;
            default:
                business_location_code = user.business_location;
        }
    }

    const defaultValues = {
        comment: "수동 입력",
        date: date || new Date().toISOString().split('T')[0], // 요청에서 받은 날짜 사용, 없으면 오늘 날짜
        department: department,
        business_location: business_location_code,
        user_id: user.full_name
    };

    let transaction;
    try {
        await assertPeriodUnlocked({
            businessLocation: defaultValues.business_location,
            department: defaultValues.department,
            date: defaultValues.date,
            actionLabel: "등록",
        });

        const { Product, Input, Output } = createModels(defaultValues.business_location, defaultValues.department);

        // 테이블 존재 여부 확인
        try {
            await Input.describe();
        } catch (tableError) {
            if (tableError.original && tableError.original.code === 'ER_NO_SUCH_TABLE') {
                console.error(`테이블이 존재하지 않습니다: ${defaultValues.business_location}_${defaultValues.department}_input`);
                return res.status(404).json({
                    success: false,
                    message: `해당 사업소(${defaultValues.business_location})와 부서(${defaultValues.department})의 입고 테이블이 존재하지 않습니다. 관리자에게 문의하세요.`,
                    error: 'TABLE_NOT_FOUND'
                });
            }
            throw tableError;
        }

        transaction = await Input.sequelize.transaction();
        const savedItems = [];

        for (const item of items) {
            const { 자재코드, 품명, 규격, 단가, 입고수량 } = item;

            // 자재코드와 입고수량이 없으면 건너뛰기
            if (!자재코드 || !입고수량) {
                console.warn("필수 정보가 누락된 항목:", item);
                continue;
            }

            // 항상 새로운 자재 등록 (material_id는 UUID로 생성)
            let product;
            let materialId = uuidv4(); // UUID 생성
            let materialCode = 자재코드;
            let retryCount = 0;
            const maxRetries = 3;

            // 단가 파싱 (쉼표 제거)
            const parseFormattedNumber = (value) => {
                if (!value) return 0;
                const numStr = value.toString().replace(/,/g, '');
                return parseFloat(numStr) || 0;
            };
            const parsedPrice = parseFormattedNumber(단가);

            while (retryCount < maxRetries) {
                try {
                    product = await Product.create({
                        material_id: materialId, // UUID로 생성된 material_id
                        material_code: materialCode, // 자재코드(구매번호)를 material_code에 저장
                        name: 품명 || null,
                        specification: 규격 || null,
                        price: parsedPrice, // 파싱된 단가 저장
                        // 나머지 필드들은 NULL로 저장 (location, category, sub_category, manufacturer, supplier, unit, appropriate 등)
                        location: null,
                        category: null,
                        sub_category: null,
                        manufacturer: null,
                        unit: null,
                        appropriate: null,
                        big_category: null
                    }, { transaction });
                    break; // 성공하면 루프 종료
                } catch (createError) {
                    if (createError.original && createError.original.code === 'ER_NO_SUCH_TABLE') {
                        console.error(`Product 테이블이 존재하지 않습니다: ${defaultValues.business_location}_${defaultValues.department}_product`);
                        await transaction.rollback();
                        return res.status(404).json({
                            success: false,
                            message: `해당 사업소(${defaultValues.business_location})와 부서(${defaultValues.department})의 자재 테이블이 존재하지 않습니다. 관리자에게 문의하세요.`,
                            error: 'TABLE_NOT_FOUND'
                        });
                    }
                    // unique 제약조건 위반 시 material_code에 타임스탬프 추가하여 재시도
                    if (createError.original && (createError.original.code === 'ER_DUP_ENTRY' || createError.name === 'SequelizeUniqueConstraintError')) {
                        retryCount++;
                        if (retryCount < maxRetries) {
                            // material_code에 타임스탬프 추가하여 고유값 생성
                            materialCode = `${자재코드}_${Date.now()}_${retryCount}`;
                            materialId = uuidv4(); // 새로운 UUID 생성
                            console.warn(`material_code 중복: ${자재코드}, 재시도: ${materialCode}, 새 material_id: ${materialId}`);
                            continue;
                        } else {
                            throw new Error(`material_code 중복으로 자재 등록 실패: ${자재코드}`);
                        }
                    }
                    throw createError;
                }
            }

            // 입고 기록 저장 (UUID material_id 사용)
            let inputRecord;
            try {
                // 입고수량 파싱 (쉼표 제거)
                const parseFormattedNumber = (value) => {
                    if (!value) return 0;
                    const numStr = value.toString().replace(/,/g, '');
                    return parseFloat(numStr) || 0;
                };
                const parsedQuantity = parseFormattedNumber(입고수량);

                inputRecord = await Input.create({
                    material_id: materialId, // UUID material_id 사용
                    quantity: parsedQuantity,
                    comment: defaultValues.comment,
                    date: defaultValues.date,
                    department: defaultValues.department,
                    business_location: defaultValues.business_location,
                    user_id: defaultValues.user_id,
                }, { transaction });
            } catch (inputError) {
                if (inputError.original && inputError.original.code === 'ER_NO_SUCH_TABLE') {
                    console.error(`Input 테이블이 존재하지 않습니다: ${defaultValues.business_location}_${defaultValues.department}_input`);
                    await transaction.rollback();
                    return res.status(404).json({
                        success: false,
                        message: `해당 사업소(${defaultValues.business_location})와 부서(${defaultValues.department})의 입고 테이블이 존재하지 않습니다. 관리자에게 문의하세요.`,
                        error: 'TABLE_NOT_FOUND'
                    });
                }
                throw inputError;
            }

            savedItems.push({
                자재코드,
                품명,
                입고수량: Number(입고수량),
                materialId: materialId,
                inputId: inputRecord.id
            });
        }

        await transaction.commit();

        return res.status(200).json({
            success: true,
            message: `${savedItems.length}개의 자재가 성공적으로 입고되었습니다.`,
            savedItems
        });
    } catch (error) {
        console.error("수동 입고 저장 실패:", error);

        // 테이블이 없는 경우 처리
        if (error.original && error.original.code === 'ER_NO_SUCH_TABLE') {
            const tableName = error.original.sqlMessage?.match(/`([^`]+)`/)?.[1] || '알 수 없는 테이블';
            console.error(`테이블이 존재하지 않습니다: ${tableName}`);
            if (transaction) {
                await transaction.rollback();
            }
            return res.status(404).json({
                success: false,
                message: `해당 사업소(${defaultValues.business_location})와 부서(${defaultValues.department})의 테이블이 존재하지 않습니다. 관리자에게 문의하세요.`,
                error: 'TABLE_NOT_FOUND',
                tableName: tableName
            });
        }

        // 트랜잭션이 있으면 롤백
        if (transaction) {
            await transaction.rollback();
        }

        return res.status(500).json({
            success: false,
            message: "수동 입고 저장 중 오류가 발생했습니다.",
            error: error.message
        });
    }
});



// api_main_product 저장 API
router.post("/manual/api-main", authMiddleware, async (req, res) => {
    const { items, type } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({
            success: false,
            message: "저장할 자재 목록이 비어있습니다."
        });
    }

    // JWT 토큰에서 사용자 정보 가져오기
    const user = req.user;

    // 기본값 설정
    const { department = "ITS", business_location, date } = req.body;

    // 사업소 코드를 이름으로 매핑
    const businessLocationMap = require('../services/businessLocation').names;

    // 요청받은 business_location이 코드라면 이름으로 변환 (없으면 그대로 사용)
    const businessLocationName = businessLocationMap[business_location] || business_location ||
        (businessLocationMap[user.business_location] || user.business_location);

    const defaultValues = {
        comment: "수동 입력 API 저장",
        date: date || new Date().toISOString().split('T')[0],
        department: department,
        business_location: businessLocationName,
        user_id: user.full_name
    };

    let transaction;
    // ApiMainProduct 모델 가져오기 (material.js에서 export 필요)
    const { ApiMainProduct } = require("../models/material");

    try {
        await assertPeriodUnlocked({
            businessLocation: businessLocationName,
            department: defaultValues.department,
            date: defaultValues.date,
            actionLabel: "등록",
        });

        transaction = await sequelize.transaction();
        const savedItems = [];

        for (const item of items) {
            const { 자재코드, 품명, 규격, 단가, 입고수량, 대분류, 중분류, 소분류 } = item;

            if (!자재코드 || !입고수량) {
                console.warn("필수 정보가 누락된 항목:", item);
                continue;
            }

            // 자재코드 생성 로직: 사업소명-부서명-자재코드
            const constructedMaterialCode = `${defaultValues.business_location}-${defaultValues.department}-${자재코드}`;
            const materialId = uuidv4();

            // 단가, 수량 파싱
            const parseFormattedNumber = (value) => {
                if (!value) return 0;
                const numStr = value.toString().replace(/,/g, '');
                return parseFloat(numStr) || 0;
            };
            const parsedPrice = parseFormattedNumber(단가);
            const parsedQuantity = parseFormattedNumber(입고수량);

            await ApiMainProduct.create({
                material_id: materialId,
                material_code: constructedMaterialCode, // 조합된 자재코드
                name: 품명 || null,
                specification: 규격 || null,
                price: parsedPrice,
                quantity: parsedQuantity, // 초기 재고/입고 수량

                // 분류 정보 저장
                big_category: 대분류 || null,
                category: 중분류 || null,
                sub_category: 소분류 || null,

                // 공통 필드
                business_location: defaultValues.business_location, // "GK사업소" 등 전체 이름
                department: defaultValues.department,
                user_id: defaultValues.user_id,
                date: defaultValues.date,
                comment: defaultValues.comment,

                // 기타 필드 (기본값 null)
                location: null,
                big_category: null,
                category: null,
                sub_category: null,
                manufacturer: null,
                supplier: null,
                unit: null
            }, { transaction });

            savedItems.push({
                material_code: constructedMaterialCode,
                name: 품명,
                quantity: parsedQuantity
            });
        }

        await transaction.commit();

        return res.status(200).json({
            success: true,
            message: `api_main_product에 ${savedItems.length}개의 항목이 저장되었습니다.`
        });

    } catch (error) {
        console.error("api_main_product 저장 실패:", error);
        if (transaction) await transaction.rollback();

        return res.status(500).json({
            success: false,
            message: "api_main_product 저장 중 오류가 발생했습니다.",
            error: error.message
        });
    }
});

module.exports = router;
