import fs from 'node:fs';
import { transform } from 'esbuild';

const renderer = new URL('../index-DAmHwBc4.js', import.meta.url);
const stylesheet = new URL('../possistem-system.css', import.meta.url);
const start = '/* REPORT_WORKSPACE_START */';
const end = '/* REPORT_WORKSPACE_END */';

function replaceBlock(file, updated) {
  const source = fs.readFileSync(file, 'utf8');
  const first = source.indexOf(start);
  const last = source.indexOf(end);
  if ((first === -1) !== (last === -1)) throw Error('Incomplete report workspace block');
  const remaining = first === -1 ? source : source.slice(0, first) + source.slice(last + end.length);
  fs.writeFileSync(file, remaining.trimEnd() + '\n\n' + start + '\n' + updated.trimEnd() + '\n' + end + '\n');
}

const component = fs.readFileSync(new URL('../reports/workspace.jsx', import.meta.url), 'utf8');
const result = await transform(component, { loader: 'jsx', jsxFactory: 'psH', jsxFragment: 'reactExports.Fragment', target: 'es2020' });
replaceBlock(renderer, result.code);
replaceBlock(stylesheet, fs.readFileSync(new URL('../reports/workspace.css', import.meta.url), 'utf8'));
