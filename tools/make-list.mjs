// apps/ 폴더를 훑어서 apps/list.json(앱 목록)을 만듦
// - GitHub에 앱을 올리면 GitHub Actions가 자동으로 실행 (.github/workflows/make-list.yml)
// - 내 컴퓨터에서 직접: node tools/make-list.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appsDir = path.join(root, 'apps');
const files = [], dirs = [], images = [];

for (const ent of fs.readdirSync(appsDir, { withFileTypes: true })) {
  const name = ent.name;
  if (name.startsWith('.')) continue;
  if (ent.isFile()) {
    if (/\.html?$/i.test(name)) files.push(name);
    else if (/\.(png|jpe?g|webp|svg)$/i.test(name)) images.push(name);
    continue;
  }
  if (!ent.isDirectory()) continue;
  if (name !== 'icons') dirs.push(name);
  for (const f of fs.readdirSync(path.join(appsDir, name), { withFileTypes: true })) {
    if (!f.isFile() || f.name.startsWith('.')) continue;
    const rel = name + '/' + f.name;
    if (name !== 'icons' && /\.html?$/i.test(f.name)) files.push(rel);
    else if (/\.(png|jpe?g|webp|svg)$/i.test(f.name)) images.push(rel);
  }
}
const sort = a => a.sort((x, y) => x.localeCompare(y, 'ko'));
const out = { files: sort(files), dirs: sort(dirs), images: sort(images) };
const target = path.join(appsDir, 'list.json');
const text = JSON.stringify(out, null, 2) + '\n';
const old = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
if (old !== text) { fs.writeFileSync(target, text); console.log('apps/list.json 갱신:', files.length + '개 앱'); }
else console.log('apps/list.json 변화 없음');
