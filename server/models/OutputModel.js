const { DataTypes } = require('sequelize');
const sequelize = require('../db/sequelize');
const { tableName } = require('../services/materialTables');

function createOutputModel(businessLocation, department) {
    const modelName = tableName(businessLocation, department, 'output');

    // 이미 모델이 존재하면 재사용
    if (sequelize.models[modelName]) {
        return sequelize.models[modelName];
    }

    const Output = sequelize.define(modelName, {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        material_id: {
            type: DataTypes.STRING,
            allowNull: false
        },
        quantity: {
            type: DataTypes.INTEGER,
            allowNull: false
        },
        comment: {
            type: DataTypes.TEXT,
            allowNull: true
        },
        date: {
            type: DataTypes.DATE,
            allowNull: false
        },
        department: {
            type: DataTypes.STRING,
            allowNull: false
        },
        business_location: {
            type: DataTypes.STRING,
            allowNull: false
        },
        user_id: {
            type: DataTypes.STRING,
            allowNull: false
        }
    }, {
        timestamps: false,
        freezeTableName: true,
        tableName: modelName
    });

    return Output;
}

module.exports = createOutputModel; 
