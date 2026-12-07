import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openCalendarStore(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const keyFile = join(directory, 'calendar.key');
  try { writeFileSync(keyFile, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const key = readFileSync(keyFile);
  const db = new DatabaseSync(join(directory, 'calendar.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS students (id TEXT PRIMARY KEY, data BLOB NOT NULL)');
  return {
    ids: () => db.prepare('SELECT id FROM students').all().map(row => row.id),
    get(id) {
      const row = db.prepare('SELECT data FROM students WHERE id = ?').get(id);
      if (!row) return null;
      const data = Buffer.from(row.data);
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(id));
      decipher.setAuthTag(data.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
    },
    put(id, profile) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(id));
      const bytes = Buffer.concat([cipher.update(JSON.stringify(profile), 'utf8'), cipher.final()]);
      db.prepare('INSERT OR REPLACE INTO students VALUES (?, ?)').run(id, Buffer.concat([iv, cipher.getAuthTag(), bytes]));
    },
    remove: id => db.prepare('DELETE FROM students WHERE id = ?').run(id),
    close: () => db.close(),
  };
}
