// migrate.js
const { exec } = require('child_process');
const path = require('path');

const sqlFile = path.join(__dirname, 'migrations', '001_create_schema.sql');

const { PGUSER = 'bot_user', PGPASSWORD = 'bot_pass', PGHOST = 'localhost', PGPORT = 5432, PGDATABASE = 'whatsapp_bot' } = process.env;

const cmd = `psql "postgresql://${PGUSER}:${PGPASSWORD}@${PGHOST}:${PGPORT}/${PGDATABASE}" -f "${sqlFile}"`;

console.log('Running migration:', cmd);
const proc = exec(cmd);
proc.stdout.pipe(process.stdout);
proc.stderr.pipe(process.stderr);
proc.on('exit', code => {
  console.log('Migration exit code', code);
});
