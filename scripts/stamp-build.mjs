// Writes the SHA-256 of every built file, so a downloaded copy can be compared with the repository's build.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
const root = 'dist';
const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((d) => d.isFile() && d.name !== 'SHA256SUMS').map((d) => join(d.parentPath, d.name)).sort();
const lines = [];
for (const f of files) lines.push(`${createHash('sha256').update(await readFile(f)).digest('hex')}  ${relative(root, f).replaceAll('\\', '/')}`);
await writeFile(join(root, 'SHA256SUMS'), lines.join('\n') + '\n');
console.log(`SHA256SUMS: ${files.length} files`);
