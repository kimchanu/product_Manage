const express = require("express");
const router = express.Router();
const db = require("../db");
const { createUploadHandler } = require("../services/materialUpload");
const { assertPeriodUnlocked } = require("../services/statementApprovalService");

const parseNumber = (value) => {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    return Number(trimmed.replace(/,/g, "")) || 0;
  }
  return Number(value) || 0;
};

const escapeIdentifier = (name) => `\`${String(name).replace(/`/g, "``")}\``;

const toMysqlDateTime = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day} 00:00:00`;
};

const getMonthEndDate = (year, monthIndex) => {
  return toMysqlDateTime(new Date(year, monthIndex + 1, 0));
};

router.post("/", createUploadHandler({ db, assertPeriodUnlocked, createTables, insertDataWithTransaction }));

async function checkTableExists(tableName) {
  const connection = await db.getConnection();
  try {
    const [rows] = await connection.query(
      "SELECT COUNT(*) as count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?",
      [tableName]
    );
    return rows[0].count > 0;
  } catch (err) {
    console.error("Table existence check failed:", err);
    throw err;
  } finally {
    connection.release();
  }
}

async function createTables(inputTable, outputTable, productTable, existingConnection) {
  const inputTableName = escapeIdentifier(inputTable);
  const outputTableName = escapeIdentifier(outputTable);
  const productTableName = escapeIdentifier(productTable);

  const createInputTable = `
    CREATE TABLE IF NOT EXISTS ${inputTableName} (
      id INT AUTO_INCREMENT PRIMARY KEY,
      business_location VARCHAR(50),
      department VARCHAR(50),
      user_id VARCHAR(50),
      material_id VARCHAR(50),
      quantity INT,
      date DATETIME DEFAULT CURRENT_TIMESTAMP,
      comment TEXT
    )`;

  const createOutputTable = `
    CREATE TABLE IF NOT EXISTS ${outputTableName} (
      id INT AUTO_INCREMENT PRIMARY KEY,
      business_location VARCHAR(50),
      department VARCHAR(50),
      user_id VARCHAR(50),
      material_id VARCHAR(50),
      quantity INT,
      date DATETIME DEFAULT CURRENT_TIMESTAMP,
      comment TEXT
    )`;

  const createProductTable = `
    CREATE TABLE IF NOT EXISTS ${productTableName} (
      id INT AUTO_INCREMENT PRIMARY KEY,
      business_location VARCHAR(50),
      department VARCHAR(50),
      user_id VARCHAR(50),
      material_id VARCHAR(50),
      material_code VARCHAR(50),
      location VARCHAR(50),
      big_category VARCHAR(50),
      category VARCHAR(50),
      sub_category VARCHAR(50),
      name VARCHAR(100),
      specification VARCHAR(100),
      manufacturer VARCHAR(50),
      supplier VARCHAR(50),
      unit VARCHAR(20),
      price INT,
      appropriate INT,
      date DATETIME DEFAULT CURRENT_TIMESTAMP
    )`;

  const connection = existingConnection || await db.getConnection();
  try {
    await connection.query(createInputTable);
    await connection.query(createOutputTable);
    await connection.query(createProductTable);
    console.log("Tables created successfully");
  } catch (err) {
    console.error("Table creation failed:", err);
    throw err;
  } finally {
    if (!existingConnection) connection.release();
  }
}

async function insertRowsInChunks(connection, tableName, columns, rows) {
  if (rows.length === 0) return;

  const tableSql = escapeIdentifier(tableName);
  const columnSql = columns.map(escapeIdentifier).join(", ");
  const batchSize = 1000;

  for (let index = 0; index < rows.length; index += batchSize) {
    const chunk = rows.slice(index, index + batchSize);
    await connection.query(`INSERT INTO ${tableSql} (${columnSql}) VALUES ?`, [chunk]);
  }
}

async function insertDataWithTransaction(inputTable, outputTable, productTable, businessLocation, department, username, csvData, selectedYear, existingConnection) {
  const connection = existingConnection || await db.getConnection();
  const carryoverDate = `${selectedYear - 1}-12-31 00:00:00`;

  try {
    await connection.beginTransaction();

    const productRows = [];
    const inputRows = [];
    const outputRows = [];

    csvData.forEach((item) => {
      const materialId = item.id;
      const price = parseNumber(item.단가);

      productRows.push([
        businessLocation,
        department,
        username,
        materialId,
        item.자재코드 || "",
        item.위치 || "",
        item.대분류 || "",
        item.중분류 || "",
        item.소분류 || "",
        item.품명 || "",
        item.규격 || "",
        item.제조사 || "",
        item.거래처 || "",
        item.단위 || "",
        price,
        parseNumber(item.적정수량),
        carryoverDate,
      ]);

      inputRows.push([
        businessLocation,
        department,
        username,
        materialId,
        parseNumber(item.inputCarryover ?? item.입고수량),
        carryoverDate,
        "엑셀 이월 누계",
      ]);

      outputRows.push([
        businessLocation,
        department,
        username,
        materialId,
        parseNumber(item.outputCarryover ?? item.출고수량),
        carryoverDate,
        "엑셀 이월 누계",
      ]);

      const monthlyInputs = Array.isArray(item.monthlyInputs) ? item.monthlyInputs : [];
      const monthlyOutputs = Array.isArray(item.monthlyOutputs) ? item.monthlyOutputs : [];

      for (let monthIndex = 0; monthIndex < 12; monthIndex += 1) {
        const inputQuantity = parseNumber(monthlyInputs[monthIndex]);
        const outputQuantity = parseNumber(monthlyOutputs[monthIndex]);
        const monthDate = getMonthEndDate(selectedYear, monthIndex);
        const comment = `${monthIndex + 1}월 엑셀 업로드`;

        if (inputQuantity !== 0) {
          inputRows.push([businessLocation, department, username, materialId, inputQuantity, monthDate, comment]);
        }

        if (outputQuantity !== 0) {
          outputRows.push([businessLocation, department, username, materialId, outputQuantity, monthDate, comment]);
        }
      }
    });

    await insertRowsInChunks(
      connection,
      productTable,
      ["business_location", "department", "user_id", "material_id", "material_code", "location", "big_category", "category", "sub_category", "name", "specification", "manufacturer", "supplier", "unit", "price", "appropriate", "date"],
      productRows
    );
    await insertRowsInChunks(
      connection,
      inputTable,
      ["business_location", "department", "user_id", "material_id", "quantity", "date", "comment"],
      inputRows
    );
    await insertRowsInChunks(
      connection,
      outputTable,
      ["business_location", "department", "user_id", "material_id", "quantity", "date", "comment"],
      outputRows
    );

    await connection.commit();
    console.log("All data inserted successfully");
    return {
      products: productRows.length,
      inputTransactions: inputRows.length,
      outputTransactions: outputRows.length,
    };
  } catch (err) {
    await connection.rollback();
    console.error("Transaction failed, all inserts rolled back:", err);
    throw err;
  } finally {
    if (!existingConnection) connection.release();
  }
}

router.post("/create-tables", async (req, res) => {
  const { businessLocation, department } = req.body;

  if (!businessLocation || !department) {
    return res.status(400).json({
      success: false,
      message: "사업소와 부서를 선택해주세요!",
    });
  }

  const { tableName } = require('../services/materialTables');
  const inputTable = tableName(businessLocation, department, 'input');
  const outputTable = tableName(businessLocation, department, 'output');
  const productTable = tableName(businessLocation, department, 'product');

  try {
    const tableExists = await checkTableExists(inputTable);
    if (tableExists) {
      return res.status(400).json({
        success: false,
        message: `이미 테이블이 존재합니다. (${inputTable})`,
      });
    }

    await createTables(inputTable, outputTable, productTable);

    res.status(200).json({
      success: true,
      message: `테이블이 성공적으로 생성되었습니다. (${inputTable}, ${outputTable}, ${productTable})`,
    });
  } catch (err) {
    console.error("테이블 생성 오류:", err);
    res.status(500).json({
      success: false,
      message: "테이블 생성 중 오류가 발생했습니다.",
      error: err.message,
    });
  }
});

router.post("/check-tables", async (req, res) => {
  const { businessLocation, department } = req.body;

  if (!businessLocation || !department) {
    return res.status(400).json({
      success: false,
      message: "사업소와 부서를 선택해주세요!",
    });
  }

  const { tableName } = require('../services/materialTables');
  const inputTable = tableName(businessLocation, department, 'input');
  const outputTable = tableName(businessLocation, department, 'output');
  const productTable = tableName(businessLocation, department, 'product');

  try {
    const inputExists = await checkTableExists(inputTable);
    const outputExists = await checkTableExists(outputTable);
    const productExists = await checkTableExists(productTable);

    res.status(200).json({
      success: true,
      exists: inputExists && outputExists && productExists,
      tables: {
        input: inputExists,
        output: outputExists,
        product: productExists,
      },
      tableNames: {
        input: inputTable,
        output: outputTable,
        product: productTable,
      },
    });
  } catch (err) {
    console.error("테이블 확인 오류:", err);
    res.status(500).json({
      success: false,
      message: "테이블 확인 중 오류가 발생했습니다.",
      error: err.message,
    });
  }
});

router.get("/", (req, res) => {
  res.status(200).json({ message: "Data retrieved successfully!" });
});

module.exports = router;
