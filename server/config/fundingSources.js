// Register one approved base directory per office/department. Never accept paths from API requests.
module.exports = [{
  id: 'gk-its', businessLocation: 'GK사업소', locationCode: 'GK', department: 'ITS',
  basePath: process.env.FUNDING_GK_ITS_ROOT || '//10.73.1.2/gk사업소/001. GK사업소(자료)/105. ITS/07. 예산관리/02. 월별소요자금청구',
}];
