import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { name, version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const releaseDir = join(root, 'release');
const archiveName = `${name}-${version}.zip`;
const files = [
  'td-content-ui.esm.min.js',
  'td-content-ui.min.cjs',
  'td-content-ui.amd.min.js',
  'td-content-ui.umd.min.js',
];
const entries = files.flatMap((file) => [file, `${file}.map`]);

await mkdir(releaseDir, { recursive: true });
const tempDir = await mkdtemp(join(releaseDir, '.pack-'));
try {
  const archive = join(tempDir, archiveName);
  execFileSync('zip', ['-q', '-MM', archive, ...entries], {
    cwd: join(root, 'dist'),
    stdio: 'inherit',
  });
  await rename(archive, join(releaseDir, archiveName));
  console.log(`Created release/${archiveName}`);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
