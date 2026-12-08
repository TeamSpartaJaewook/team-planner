// 부팅: 저장 모드 결정 → (Firestore) 로그인·권한·데이터 준비 → 앱 시작
//   기본: Firestore 실시간 공유(로그인 필요) / 주소 뒤 ?local=1: 이 브라우저에만 저장
(function (SM) {
  'use strict';

  const LOCAL_KEY = 'sm_schedule_v1';

  async function boot() {
    const params = new URLSearchParams(location.search);
    const config = window.SM_FIREBASE_CONFIG;
    const defaults = window.SM_SEED ? window.SM_SEED.settings : null; // 빈 DB에 시트를 처음 올릴 때 공휴일 등 기본값
    if (!config || params.has('local')) {
      const store = new SM.store.LocalStore(LOCAL_KEY, window.SM_SEED || SM.gate.blankSeed());
      const sync = SM.createSheetSync({ store, source: SM.sheetSource.createSheetSource(null), base: SM.createSheetBase(null), defaults });
      const exporter = SM.createSheetExport({ store, source: sync.source });
      SM.startApp({ store, access: new SM.LocalAccess(), user: null, sync, exporter, tcStore: new SM.tc.LocalTcStore() });
      return;
    }

    firebase.initializeApp(config);
    const auth = firebase.auth();
    const db = firebase.firestore();
    // 회사 외 메일: meta/allowlist 에 있으면 통과(보안 규칙이 본인 메일이 있을 때만 읽기 허용)
    const isExtraAllowed = (u) => db.doc('meta/allowlist').get()
      .then((snap) => snap.exists && (snap.data().emails || []).includes(u.email.toLowerCase()))
      .catch((err) => { if (err.code === 'permission-denied') return false; throw err; });
    const user = await SM.gate.signIn(auth, window.SM_ALLOWED_DOMAIN, isExtraAllowed);

    // 시작 전 오류는 게이트 화면, 시작 후 오류는 토스트로 보낸다
    let onError = SM.gate.fatal;
    const access = new SM.Access(db, user.email);
    await access.ready();
    await SM.gate.ensureAdmin(access);

    const store = new SM.store.FirestoreStore(db, (err) => onError(err));
    await store.ready();
    const source = SM.sheetSource.createSheetSource(auth);
    const sync = SM.createSheetSync({ store, source, base: SM.createSheetBase(db, access.email), defaults });
    await SM.gate.ensureData(store, access, window.SM_SEED, sync);

    const exporter = SM.createSheetExport({ store, source });
    // TC는 별도 구독: 권한 오류가 나도 일정 화면은 막지 않는다(TC 탭에만 표시)
    const tcStore = new SM.tc.FirestoreTcStore(db, access.email);
    const app = SM.startApp({ store, access, user, sync, exporter, tcStore, signOut: () => auth.signOut().then(() => location.reload()) });
    onError = (err) => {
      console.error('[일정툴]', err);
      app.toast(err.code === 'permission-denied' ? '권한이 없어 저장되지 않았습니다' : SM.gate.describe(err));
    };
  }

  document.addEventListener('DOMContentLoaded', () => {
    boot().catch(SM.gate.fatal);
  });
})(window.SM = window.SM || {});
