/* =========================================================
   교실 서랍 연결 도우미 — 앱(HTML) 안에 넣으면 진행 상황이 학생 계정에 저장돼

   ▶ 앱에 넣는 법 (apps/<폴더>/앱.html 기준)
     <script src="../classdrawer.js"></script>

   ▶ 쓰는 법
     ClassDrawer.onLoad(function (saved, student) {
       // saved: 지난번 저장한 것 {percent, done, state} 또는 null(처음)
       // student: {num, nick} (교실 서랍 밖에서 열면 null)
       if (saved && saved.state) { ...이어하기... }
     });
     ClassDrawer.save({ percent: 40, state: { level: 3, score: 120 } });   // 진행 중
     ClassDrawer.complete({ score: 300 });                                // 다 했을 때 (100%, 완료)

   - percent: 0~100 숫자,  state: 다음에 이어하기 위한 아무 값(객체·배열·글자)
   - 자주 불러도 괜찮아 (교실 서랍이 모아서 1~2초에 한 번 저장)
   - 교실 서랍 밖에서 파일만 열면 이 브라우저(localStorage)에 저장돼
   ========================================================= */
(function () {
  if (window.ClassDrawer) return;
  var KEY = 'classdrawer-local:' + location.pathname;
  var inFrame = window.parent !== window;
  var launcher = false, ready = false, saved = null, student = null, preview = false, waiters = [];

  function readLocal() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function finish() {
    if (ready) return;
    ready = true;
    var w = waiters.splice(0);
    for (var i = 0; i < w.length; i++) try { w[i](saved, student); } catch (e) { console.error(e); }
  }

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || e.origin !== location.origin) return;
    var d = e.data;
    if (!d || d.cd !== 1 || d.type !== 'hello') return;
    launcher = true; saved = d.progress || null; student = d.student || null; preview = !!d.preview;
    finish();
  });

  if (inFrame) {
    try { window.parent.postMessage({ cd: 1, type: 'ready' }, location.origin); } catch (e) {}
    setTimeout(function () { if (!ready) { saved = readLocal(); finish(); } }, 1500);
  } else {
    saved = readLocal();
    ready = true;
  }

  function save(p) {
    p = p || {};
    var msg = { cd: 1, type: 'save' };
    if (p.percent != null) msg.percent = Math.max(0, Math.min(100, Math.round(Number(p.percent) || 0)));
    if (p.done != null) msg.done = !!p.done;
    if ('state' in p) msg.state = p.state === undefined ? null : p.state;
    // 이어하기용으로 내 쪽에도 기억
    saved = saved || {};
    for (var k in msg) if (k !== 'cd' && k !== 'type') saved[k] = msg[k];
    if (launcher) window.parent.postMessage(msg, location.origin);
    else try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) {}
  }

  window.ClassDrawer = {
    onLoad: function (cb) { if (ready) setTimeout(function () { cb(saved, student); }, 0); else waiters.push(cb); },
    save: save,
    complete: function (state) { var p = { percent: 100, done: true }; if (arguments.length) p.state = state; save(p); },
    reset: function () { save({ percent: 0, done: false, state: null }); },
    get student() { return student; },
    get inLauncher() { return launcher; },
    get preview() { return preview; }
  };
})();
