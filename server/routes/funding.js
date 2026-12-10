const { createFundingRouter } = require('./fundingRouter');
module.exports = createFundingRouter({
  authenticate: require('../middleware/authMiddleware'),
  sources: require('../config/fundingSources'),
  store: require('../services/fundingStore'),
  scan: require('../services/fundingImport').scanFolder,
});
