// Pembungkus perintah lama (node mobile/scripts/cek-utils.mjs): tes util sekarang di mobile/tests (node:test).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const mobile = fileURLToPath(new URL('..', import.meta.url));
const { status } = spawnSync(process.execPath, ['--test', 'tests/*.test.mjs'], { cwd: mobile, stdio: 'inherit' });
process.exit(status ?? 1);
