const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
let secret;
function getJwtSecret() {
  if (secret) return secret;
  if (process.env.JWT_SECRET) {
    if (process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters.');
    return (secret = process.env.JWT_SECRET);
  }
  const directory = path.join(__dirname, '../runtime-secrets');
  const file = path.join(directory, 'jwt.key');
  fs.mkdirSync(directory, { recursive: true });
  if (!fs.existsSync(file)) {
    try { fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'), { flag: 'wx', mode: 0o600 }); }
    catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  secret = fs.readFileSync(file, 'utf8').trim();
  if (secret.length < 32) { secret = undefined; throw new Error('Invalid persisted JWT secret.'); }
  return secret;
}
module.exports = { getJwtSecret };
