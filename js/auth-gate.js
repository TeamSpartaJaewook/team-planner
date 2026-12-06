// 시작 게이트: 로그인(회사 메일만) → 첫 관리자 지정 → 빈 DB 초기 데이터 업로드
// 화면 전체를 덮는 안내 카드(#gate) 하나로 단계별 메시지를 보여준다.
(function (SM) {
  'use strict';

  const esc = (s) => SM.renderUtil.esc(s);

  function el() {
    return document.getElementById('gate');
  }

  /** 안내 카드 표시. buttons: [{label, kind, onClick}] */
  function show(title, message, buttons = []) {
    const g = el();
    g.innerHTML = `<div class="gate-card"><h2>${esc(title)}</h2><p>${message}</p>`
      + `<div class="gate-btns">${buttons.map((b, i) => `<button class="btn ${b.kind || ''}" data-gi="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    g.querySelectorAll('[data-gi]').forEach((btn) => {
      btn.addEventListener('click', () => buttons[Number(btn.dataset.gi)].onClick(btn));
    });
    g.hidden = false;
  }

  function hide() {
    el().hidden = true;
  }

  /** 오류를 사람이 읽을 문장으로 */
  function describe(err) {
    const code = err && err.code ? err.code : '';
    if (code === 'permission-denied') return '권한이 없습니다. 회사 메일로 로그인했는지, Firestore 보안 규칙이 게시됐는지 확인해 주세요.';
    if (code === 'auth/popup-blocked') return '팝업이 차단됐습니다. 브라우저에서 팝업을 허용해 주세요.';
    if (code === 'auth/unauthorized-domain') return '이 주소는 Firebase 로그인 허용 도메인이 아닙니다. (Authentication → 설정 → 승인된 도메인)';
    return `${code ? `[${code}] ` : ''}${err && err.message ? err.message : String(err)}`;
  }

  function fatal(err) {
    console.error('[일정툴]', err);
    show('문제가 발생했습니다', esc(describe(err)), [{ label: '새로고침', kind: 'primary', onClick: () => location.reload() }]);
  }

  /**
   * Google 로그인 후 허용된 메일이면 user 반환
   * @param isExtraAllowed (user) → Promise<boolean> 회사 도메인 외 허용 메일 확인
   */
  function signIn(auth, domain, isExtraAllowed) {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' }); // 외부 허용 메일도 고를 수 있게 도메인 제한 없음
    const popup = () => auth.signInWithPopup(provider).catch((err) => {
      if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') return;
      fatal(err);
    });
    show('로그인', '불러오는 중…');
    return new Promise((resolve) => {
      auth.onAuthStateChanged((user) => {
        if (!user) {
          show('Team Planner', `<b>@${esc(domain)}</b> 또는 허용된 Google 계정으로 로그인해 주세요.`, [{ label: 'Google로 로그인', kind: 'primary', onClick: popup }]);
          return;
        }
        const email = (user.email || '').toLowerCase();
        const pass = email.endsWith(`@${domain}`) ? Promise.resolve(true) : isExtraAllowed(user);
        show('로그인', '권한 확인 중…');
        pass.then((ok) => {
          if (ok) { hide(); resolve(user); return; }
          show('허용되지 않은 계정입니다', `${esc(user.email)} 은(는) 사용할 수 없습니다.<br><b>@${esc(domain)}</b> 계정으로 로그인하거나 관리자에게 허용 메일 추가를 요청해 주세요.`,
            [{ label: '다른 계정으로 로그인', kind: 'primary', onClick: () => auth.signOut().then(popup) }]);
        }).catch(fatal);
      });
    });
  }

  /** 관리자가 아무도 없으면 첫 관리자 지정 기회를 준다 */
  function ensureAdmin(access) {
    if (access.hasAnyAdmin()) return Promise.resolve();
    return new Promise((resolve) => {
      show('관리자가 아직 없습니다',
        `처음 한 번만 필요한 단계입니다. <b>${esc(access.email)}</b> 계정을 첫 관리자로 등록할까요?<br>관리자는 팀원·프로젝트 추가와 관리자 지정을 할 수 있습니다.`,
        [
          { label: '일반 편집자로 계속', onClick: () => { hide(); resolve(); } },
          { label: '내 계정을 관리자로 등록', kind: 'primary', onClick: (b) => {
            b.disabled = true;
            access.claimFirstAdmin().then(() => { hide(); resolve(); }).catch(fatal);
          } },
        ]);
    });
  }

  /** 시드 파일이 없을 때(배포 사이트) 쓰는 빈 데이터: 오늘이 속한 달부터 6개월 */
  function blankSeed() {
    const start = `${SM.date.today().slice(0, 7)}-01`;
    const d = new Date(`${start}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 6, 0); // 6개월 뒤 달의 0일 = 그 전달 말일
    const end = SM.date.format(d);
    return { members: [], projects: [], tasks: [], assignments: [], settings: { rangeStart: start, rangeEnd: end, holidays: [], rotations: [], workTypes: [] } };
  }

  /** 빈 DB에 data를 올리고, 반영되면 게이트를 닫는다 */
  function upload(store, data, btn, resolve) {
    btn.disabled = true;
    btn.textContent = '올리는 중…';
    const off = store.subscribe(() => { if (store.isEmpty()) return; off(); hide(); resolve(); }); // settings까지 도착해야 시작
    store.uploadSeed(data).catch(fatal);
  }

  /** DB가 비어 있으면: 관리자는 초기 데이터 업로드, 편집자는 대기 */
  function ensureData(store, access, seed, sync) {
    if (!store.isEmpty()) return Promise.resolve();
    return new Promise((resolve) => {
      if (!access.isAdmin()) {
        show('데이터 준비 중', '아직 데이터가 없습니다. 관리자가 초기 데이터를 올리면 자동으로 열립니다.');
        const off = store.subscribe(() => { if (store.isEmpty()) return; off(); hide(); resolve(); }); // settings까지 도착해야 시작
        return;
      }
      // 시트 가져오기로 데이터가 생기면 게이트를 닫는다
      const off = store.subscribe(() => { if (store.isEmpty()) return; off(); hide(); resolve(); });
      const buttons = [{ label: '구글 시트에서 가져오기', kind: 'primary', onClick: () => sync.open() }];
      if (seed) buttons.push({ label: '저장된 시트 데이터 올리기', onClick: (b) => upload(store, seed, b, resolve) });
      buttons.push({ label: '빈 상태로 시작', onClick: (b) => upload(store, blankSeed(), b, resolve) });
      show('데이터베이스가 비어 있습니다', '구글 시트 주소를 넣으면 시트 일정을 그대로 옮겨 옵니다.<br>이후에도 <b>시트 가져오기</b> 버튼으로 시트에서 바뀐 내용만 반영할 수 있습니다.', buttons);
    });
  }

  SM.gate = { show, hide, fatal, describe, signIn, ensureAdmin, ensureData, blankSeed };
})(window.SM = window.SM || {});
