/* =========================================
   Firebase 연결 정보
   - Firebase 콘솔 → 프로젝트 설정 → 내 앱(웹 </>) → "SDK 설정 및 구성"의 값을 그대로 붙여 넣어
   - 이 값은 비밀이 아니야 (공개 저장소에 올라가도 괜찮음).
     실제 보안은 Firestore 보안 규칙(firestore.rules)이 지켜 줘.
   - apiKey가 비어 있으면 "체험 모드"로 돌아가 (이 컴퓨터 브라우저에만 저장)
   ========================================= */
export const firebaseConfig = {
  apiKey: "AIzaSyD2-bH39cg3i9s3x8gmuH_OgZk33aMtzEU",
  authDomain: "class-app-drawer.firebaseapp.com",
  projectId: "class-app-drawer",
  storageBucket: "class-app-drawer.firebasestorage.app",
  messagingSenderId: "993649988902",
  appId: "1:993649988902:web:b1cfb9f80d996b45c3dde7"
};
