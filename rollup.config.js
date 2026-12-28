import { cp, readFile, writeFile } from 'node:fs/promises';
import terser from '@rollup/plugin-terser';

const { version } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
const release = process.env.CONTENT_UI_RELEASE === '1';
const formats = [
  { file: 'dist/td-content-ui.js', minifiedFile: 'dist/td-content-ui.esm.min.js', format: 'es' },
  { file: 'dist/td-content-ui.cjs', minifiedFile: 'dist/td-content-ui.min.cjs', format: 'cjs' },
  {
    file: 'dist/td-content-ui.amd.js',
    minifiedFile: 'dist/td-content-ui.amd.min.js',
    format: 'amd',
  },
  {
    file: 'dist/td-content-ui.umd.js',
    minifiedFile: 'dist/td-content-ui.umd.min.js',
    format: 'umd',
    name: 'TDContentUI',
  },
];

export default {
  input: '.build/index.js',
  output: formats.flatMap(({ minifiedFile, ...format }) => {
    const output = {
      ...format,
      sourcemap: true,
      intro: `const __TD_CONTENT_UI_VERSION__ = ${JSON.stringify(version)};`,
    };
    return release ? [output, { ...output, file: minifiedFile, plugins: [terser()] }] : [output];
  }),
  plugins: [
    {
      name: 'copy-types',
      async closeBundle() {
        const declarations = {
          recursive: true,
          filter: (path) => !path.endsWith('.js') && !path.endsWith('.js.map'),
        };
        await cp('.build', 'dist/types', declarations);
        await cp('.build', 'dist/types-cjs', declarations);
        await writeFile('dist/types-cjs/package.json', '{"type":"commonjs"}\n');
        // Keep declaration-map source paths usable in the published package.
        await cp('src', 'dist/src', { recursive: true });
      },
    },
  ],
};
