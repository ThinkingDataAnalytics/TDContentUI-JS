import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const { version, description } = JSON.parse(await readFile('package.json', 'utf8'));
const manifest = JSON.parse(await readFile('npm/web.json', 'utf8'));
const target = 'dist/npm';
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });

// npm 和 OSS 使用同一份压缩结果。仅 OSS 下载包附带源码映射。
async function copyBundle(file) {
  const source = await readFile(join('dist', file), 'utf8');
  await writeFile(join(target, file), source.replace(/^\/\/# sourceMappingURL=.*$/gm, ''));
}

for (const file of [
  'td-content-ui.esm.min.js',
  'td-content-ui.min.cjs',
  'td-content-ui.umd.min.js',
  'td-content-ui.amd.min.js',
]) {
  await copyBundle(file);
}
for (const dir of ['types', 'types-cjs']) {
  await mkdir(join(target, dir));
  for (const name of ['index', 'runtime', 'protocol', 'types']) {
    await copyBundle(`${dir}/${name}.d.ts`);
  }
}
await copyFile('dist/types-cjs/package.json', join(target, 'types-cjs/package.json'));
await copyFile('npm/README.md', join(target, 'README.md'));
await writeFile(
  join(target, 'package.json'),
  JSON.stringify({ ...manifest, version, description }, null, 2) + '\n',
);
