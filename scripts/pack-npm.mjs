import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

const name = 'thinkingdata-content-ui';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const release = resolve('release');
await mkdir(release, { recursive: true });
const work = await mkdtemp(join(release, '.npm-'));
try {
  const [pack] = JSON.parse(
    execFileSync('npm', [
      'pack',
      './dist/npm',
      '--ignore-scripts',
      '--json',
      '--pack-destination',
      work,
    ]),
  );
  assert.equal(pack.name, name);
  assert.equal(pack.version, version);
  const files = [
    'README.md',
    'package.json',
    'td-content-ui.esm.min.js',
    'td-content-ui.min.cjs',
    'td-content-ui.umd.min.js',
    'td-content-ui.amd.min.js',
    'types-cjs/package.json',
    ...['types', 'types-cjs'].flatMap((dir) =>
      ['index', 'runtime', 'protocol', 'types'].map((file) => `${dir}/${file}.d.ts`),
    ),
  ];
  assert.deepEqual(pack.files.map((file) => file.path).sort(), files.sort());

  // 校验实际的 tgz，避免工程内的自引用掩盖入口或声明文件缺失。
  await writeFile(join(work, 'package.json'), '{"private":true}');
  execFileSync(
    'npm',
    ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', './' + pack.filename],
    {
      cwd: work,
    },
  );
  const load = createRequire(join(work, 'consumer.cjs'));
  const { main, jsdelivr, unpkg } = load(`${name}/package.json`);
  assert.equal(main, './td-content-ui.min.cjs');
  assert.equal(jsdelivr, './td-content-ui.umd.min.js');
  assert.equal(unpkg, jsdelivr);
  await writeFile(join(work, 'consumer.mjs'), `export * from '${name}';`);
  const esm = await import(pathToFileURL(join(work, 'consumer.mjs')));
  const umd = {};
  const amd = {};
  const script = (file) => readFile(load.resolve(`${name}/td-content-ui.${file}.min.js`), 'utf8');
  runInNewContext(await script('umd'), umd);
  runInNewContext(await script('amd'), { define: (_, factory) => factory(amd) });
  for (const sdk of [esm, load(name), umd.TDContentUI, amd]) {
    assert.equal(sdk.getSDKVersion(), version);
    assert.equal(typeof sdk.contentUI.show, 'function');
    assert.equal(typeof sdk.createContentUI, 'function');
  }
  const consumers = ['consumer.mts', 'consumer.cts'];
  for (const file of consumers) {
    const code = await readFile(join('tests/types', file), 'utf8');
    await writeFile(join(work, file), code.replaceAll('td-content-ui-js', name));
  }
  execFileSync(
    process.execPath,
    [
      resolve('node_modules/typescript/bin/tsc'),
      '--noEmit',
      '--strict',
      '--module',
      'node16',
      ...consumers,
    ],
    { cwd: work, stdio: 'inherit' },
  );
  await rename(join(work, pack.filename), join(release, pack.filename));
  console.log(`Verified release/${pack.filename}`);
} finally {
  await rm(work, { recursive: true, force: true });
}
