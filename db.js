// db.js
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: process.env.PGPORT ? parseInt(process.env.PGPORT) : 5432,
  database: process.env.PGDATABASE || 'whatsapp_bot',
  user: process.env.PGUSER || 'bot_user',
  password: process.env.PGPASSWORD || 'bot_pass',
  ssl: process.env.PGSSLMODE === 'require'
});

async function query(text, params) {
  const res = await pool.query(text, params);
  return res;
}

async function getUserByPhone(phone) {
  const res = await query('SELECT * FROM users WHERE phone_number = $1', [phone]);
  return res.rows[0];
}

async function createUserIfNotExists(phone) {
  const res = await query(
    `INSERT INTO users (phone_number) VALUES ($1)
     ON CONFLICT (phone_number) DO NOTHING
     RETURNING *`,
    [phone]
  );
  if (res.rows.length) return res.rows[0];
  return getUserByPhone(phone);
}

async function upsertAnswers(phone, answersJson) {
  const res = await query(
    `UPDATE users SET answers_json = $1, updated_at = now()
     WHERE phone_number = $2 RETURNING *`,
    [answersJson, phone]
  );
  if (res.rows.length) return res.rows[0];
  const ins = await query(`INSERT INTO users (phone_number, answers_json) VALUES ($1,$2) RETURNING *`, [phone, answersJson]);
  return ins.rows[0];
}

module.exports = {
  pool,
  query,
  getUserByPhone,
  createUserIfNotExists,
  upsertAnswers
};
