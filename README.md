# 교실 서랍 (학생용)

앱 서랍과 같은 화면에 **학생 로그인 + 학생별 진행 상황**을 더한 사이트.

- 학생 화면: `index.html` (학급 코드 + 번호 + PIN 4자리로 로그인)
- 선생님 화면: `teacher.html` (학급 만들기, 학생 계정 만들기·PIN 바꾸기·삭제, 진행 현황 표, 로그인 카드 인쇄)
- 계정·진행 상황 저장: Firebase (Authentication + Firestore, 무료 Spark 요금제)
- 주소 끝에 `?demo`를 붙이면 **체험 모드**(이 브라우저에만 저장, 학급 코드 `demo` · 번호 1~3 · PIN `1234`)

## 폴더 구조
```
index.html            학생 화면
teacher.html          선생님 화면
js/firebase-config.js Firebase 연결 정보 (비밀 아님)
js/backend.js         로그인·저장 코드
js/apps.js            앱 목록 읽기 (apps/list.json)
apps/list.json        앱 목록 — 앱을 올리면 GitHub Actions가 자동으로 새로 만듦
tools/make-list.mjs   list.json 만드는 스크립트 (내 컴퓨터에서: node tools/make-list.mjs)
.github/workflows/    자동 작업 설정
apps/settings.js      제목·폴더·앱 아이콘/색/설명
apps/classdrawer.js   앱에 넣는 연결 도우미 (진행 상황 저장)
apps/<폴더>/<앱>.html  앱들
firestore.rules       Firestore 보안 규칙 (콘솔에 붙여 넣기)
```

## Firebase 처음 설정 (한 번만)
1. https://console.firebase.google.com → **프로젝트 추가** (Google 애널리틱스는 꺼도 됨). 요금제는 **Spark(무료)** 그대로. Blaze로 바꾸지 않기.
2. **빌드 → Authentication → 시작하기 → 이메일/비밀번호** 사용 설정 (이메일 링크는 끔)
3. **빌드 → Firestore Database → 데이터베이스 만들기** → 위치 `asia-northeast3 (서울)` → **프로덕션 모드**
4. Firestore **규칙** 탭 → `firestore.rules` 내용을 통째로 붙여 넣고 **게시**
5. **프로젝트 설정(⚙) → 내 앱 → 웹(</>)** 앱 등록 → 나오는 `firebaseConfig` 값을 `js/firebase-config.js`에 붙여 넣기
6. 사이트의 `teacher.html` → **처음이에요 · 계정 만들기** → **이 계정을 선생님으로 등록** (처음 한 번만 됨, 그 뒤엔 아무도 선생님 등록 불가)
7. 학급 만들기 → 학생 관리 탭에서 계정 만들기 → **로그인 카드 인쇄**
   - **엑셀로 넣기**: "양식 내려받기" → 번호·이름·PIN 채우기 → "엑셀 파일 올리기" → 미리보기 확인 → 적용
     (PIN 비우면 자동, 이미 있는 번호는 이름·PIN만 바뀌고 진행 상황은 유지)
   - **번호만으로**: 번호 범위만 넣으면 PIN 자동
   - **학급 삭제**: 학생 관리 탭 맨 아래. 학급 코드를 똑같이 입력해야 지워짐 (계정·진행 상황 모두 삭제)

## 앱이 진행 상황을 저장하게 하려면
앱 HTML의 `<head>`에 한 줄 넣기 (앱이 `apps/<폴더>/` 안에 있을 때):
```html
<script src="../classdrawer.js"></script>
```
그리고
```js
ClassDrawer.onLoad(function (saved, student) {
  // saved = {percent, done, state} 또는 null
  if (saved && saved.state) { /* 이어하기 */ }
});
ClassDrawer.save({ percent: 40, state: { level: 3 } }); // 진행 중
ClassDrawer.complete({ score: 300 });                   // 끝
```
- 도우미를 안 넣은 앱도 **열어 본 기록**(횟수·마지막 시간)은 자동으로 남아.
- 예시: `apps/수업/구구단 연습.html`
- 진행 상황은 파일 이름으로 구분해. 파일 이름을 바꾸면 `settings.js`에서 `"id": "예전 파일 이름"`을 적어 줘야 이어져.

## 알아둘 점
- 학생 실명은 저장하지 않음 (번호 + 선택 별명만). 내부 로그인 주소는 `코드-번호@students.example.com` 형식의 가짜 주소라 메일이 가지 않아.
- PIN은 선생님만 볼 수 있게 Firestore `pins`에 저장돼 (PIN 바꾸기·카드 인쇄용).
- PIN이 4자리라 보안이 아주 강하지는 않아 (Firebase가 여러 번 틀리면 잠깐 막아 줌). 성적처럼 민감한 정보는 넣지 않기.
- 무료 범위: 하루 읽기 5만, 쓰기 2만 번 정도. 서랍이 진행 상황을 **5초에 한 번만** 모아서 저장해서(완료·앱 닫기는 바로) 한 반이 쓰기엔 충분해.
- 앱 목록은 사이트 안의 `apps/list.json`을 읽어서, 반 전체가 같은 학교 인터넷으로 동시에 열어도 막히지 않아.
  앱을 GitHub에 올리면 1분쯤 뒤 자동으로 목록이 갱신돼 (저장소 Actions 탭에서 확인).
- 이름 칸에는 실명을 써도 되지만, 학생 본인과 선생님만 볼 수 있어. 걱정되면 별명을 써.
- 배포 후 예전 파일이 열리면: `sw.js`가 네트워크 우선이라 새로고침 한두 번이면 바뀜. 크게 바꿨으면 `sw.js`의 `CACHE` 이름 숫자를 올리기.
