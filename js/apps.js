/* =========================================================
   앱 목록 불러오기 (학생 화면·선생님 화면 같이 씀)
   - apps/<폴더>/<앱>.html 을 GitHub API로 자동 인식
   - 아이콘·색·설명·id는 apps/settings.js
   ========================================================= */
export const PALETTE = ['#A6DCB8', '#C9E7AE', '#F6E3A3', '#F3BEBE', '#CFEBD8', '#E3F1D2', '#FAEFCB', '#F8DADA'];
const CACHE_KEY = 'classdrawer-cache';

export function hashColor(str) { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }
export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function appURL(a) { return 'apps/' + a.path.split('/').map(encodeURIComponent).join('/'); }
export function iconHTML(a) {
  if (a.image) return `<img src="${esc(a.image)}" alt="">`;
  return a.icon ? `<span class="emoji">${esc(a.icon)}</span>` : `<span class="letter">${esc([...a.name][0] || '?')}</span>`;
}

function loadSettings() {
  // <script>로 읽어서 settings.js를 그냥 자바스크립트 파일로 둘 수 있음
  return new Promise(res => {
    document.querySelectorAll('script[data-settings]').forEach(x => x.remove());
    window.APP_SETTINGS = undefined;
    const sc = document.createElement('script');
    sc.src = 'apps/settings.js?v=' + Date.now(); sc.dataset.settings = '1';
    sc.onload = () => res(window.APP_SETTINGS || {});
    sc.onerror = () => res({ __missing: true });
    document.head.appendChild(sc);
  });
}
function detectRepo(s) {
  if (s.repo && s.repo.includes('/')) { const [owner, name] = s.repo.split('/'); return { owner, name, branch: s.branch || null }; }
  const h = location.hostname;
  if (h.endsWith('.github.io')) {
    const owner = h.replace('.github.io', '');
    const seg = location.pathname.split('/').filter(Boolean)[0];
    const name = (seg && !seg.endsWith('.html')) ? seg : h;
    return { owner, name, branch: s.branch || null };
  }
  return null;
}
async function fetchTree(repo) {
  const branches = repo.branch ? [repo.branch] : ['main', 'master'];
  for (const b of branches) {
    const r = await fetch(`https://api.github.com/repos/${repo.owner}/${repo.name}/git/trees/${encodeURIComponent(b)}?recursive=1`);
    if (r.ok) { repo.branch = b; return (await r.json()).tree; }
    if (r.status === 403 || r.status === 429) throw new Error('limit');
  }
  throw new Error('notfound');
}
function parseTree(tree) {
  const files = [], dirs = new Set(), images = [];
  for (const t of tree) {
    if (!t.path.startsWith('apps/')) continue;
    const rel = t.path.slice(5), parts = rel.split('/');
    if (t.type === 'tree' && parts.length === 1) dirs.add(parts[0]);
    if (t.type === 'blob' && /\.(png|jpe?g|webp|svg)$/i.test(rel)) images.push(rel);
    if (t.type === 'blob' && /\.html?$/i.test(rel) && parts.length <= 2) {
      files.push(rel);
      if (parts.length === 2) dirs.add(parts[0]);
    }
  }
  return { files, dirs: [...dirs].filter(d => d !== 'icons'), images };
}
function prettyName(file) {
  return file.replace(/\.html?$/i, '').replace(/_/g, ' ').replace(/\s*\(?copy\)?\s*$/i, '').replace(/\s{2,}/g, ' ').trim();
}
/* 진행 상황을 저장할 때 쓰는 앱 이름표.
   기본은 파일 이름(폴더 바꿔도 유지). settings.js에서 "id"로 직접 정할 수도 있음 */
export function makeId(s) {
  const id = String(s).replace(/[\/\\#?%]/g, '_').replace(/^\.+$/, '_').replace(/^__(.*)__$/, '_$1_').slice(0, 150);
  return id || '_';
}

/* 앱 목록: apps/list.json (GitHub Actions가 앱을 올릴 때마다 자동으로 만듦)
   → 사이트 안의 파일이라 반 전체가 같은 인터넷에서 동시에 열어도 막히지 않음.
   list.json을 못 읽을 때만 GitHub API(1시간 60번 제한)로 한 번 더 시도 */
async function fetchList() {
  const r = await fetch('apps/list.json?v=' + Date.now(), { cache: 'no-cache' });
  if (!r.ok) throw new Error('nolist');
  const j = await r.json();
  if (!Array.isArray(j.files)) throw new Error('nolist');
  return { files: j.files, dirs: (j.dirs || []).filter(d => d !== 'icons'), images: j.images || [] };
}

export async function loadAppList() {
  const settings = await loadSettings();
  const repo = detectRepo(settings);
  let data = null, note = '';
  try { data = await fetchList(); }
  catch (e) {
    if (repo) {
      try { data = parseTree(await fetchTree(repo)); }
      catch (x) { if (x.message === 'limit') note = '잠시 후 새로고침하면 최신 목록이 떠요 (저장된 목록 표시 중)'; }
    }
  }
  if (data) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ data, at: Date.now() })); } catch (e) {} }
  else {
    let c = null; try { c = JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (x) {}
    if (c) { data = c.data; note = note || '저장된 목록을 보여주는 중이에요'; }
  }
  if (!data) {
    // 깃허브 밖(내 컴퓨터 미리보기)에서는 settings.js에 적힌 앱만
    data = { files: Object.keys(settings.apps || {}), dirs: Object.keys(settings.folders || {}), images: [] };
    if (!repo) note = '내 컴퓨터 미리보기: settings.js에 적힌 앱만 보여요';
  }

  const images = new Set(data.images || []);
  const autoImage = path => {
    const base = path.replace(/\.html?$/i, '');
    for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'svg']) if (images.has(base + '.' + ext)) return 'apps/' + (base + '.' + ext).split('/').map(encodeURIComponent).join('/');
    return '';
  };
  const conf = settings.apps || {}, hidden = new Set(settings.hidden || []);
  const folderOrder = Object.keys(settings.folders || {});
  const apps = data.files.filter(f => !hidden.has(f)).map(path => {
    const parts = path.split('/'), c = conf[path] || {};
    const file = parts[parts.length - 1];
    return {
      path, id: makeId(c.id || file.replace(/\.html?$/i, '')),
      folder: parts.length === 2 ? parts[0] : '기타',
      name: c.name || prettyName(file),
      icon: c.icon || '', color: c.color || hashColor(path),
      image: c.image ? 'apps/' + c.image.split('/').map(encodeURIComponent).join('/') : autoImage(path),
      desc: c.desc || '', order: c.order ?? 999
    };
  }).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko'));

  const all = new Set([...folderOrder, ...data.dirs, ...apps.map(a => a.folder)]);
  const folders = [...all].sort((a, b) => {
    const ia = folderOrder.indexOf(a), ib = folderOrder.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'ko');
  });
  return { settings, repo, apps, folders, note };
}
