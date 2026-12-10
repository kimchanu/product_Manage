// Optional local development server; production mounts the same router in server.js.
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const express = require('express');
const app = express();
app.use(require('cors')());
app.use(express.json({ limit: '1mb' }));
app.use('/api/funding', require('../routes/funding'));
const port = Number(process.env.FUNDING_PORT || 5001);
app.listen(port, '127.0.0.1', () => console.log(`Funding API: http://127.0.0.1:${port}`));
