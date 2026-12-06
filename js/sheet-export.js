// 시트로 저장(관리자): 웹 데이터를 원본과 같은 배치로 그려 같은 시트 파일의 별도 탭(기본 'Team Planner')에 통째로 쓴다
// 원본 탭(가져오기 주소의 탭)은 건드리지 않는다. 저장할 때마다 그 탭만 비우고 다시 그린다
(function (SM) {
  'use strict';

  const DEFAULT_TAB = 'Team Planner';
  const esc = (s) => SM.renderUtil.esc(s);

  /**
   * @param env { store, source(sheet-source) }
   */
  function createSheetExport(env) {
    const D = SM.dialog;

    async function save(root) {
      const out = root.querySelector('.sync-out');
      const url = D.val(root, 'url');
      const tab = DEFAULT_TAB; // 다른 탭을 실수로 덮어쓰지 않게 탭 이름은 고정
      const grid = SM.buildSheetGrid(env.store.getState());
      out.innerHTML = `<p class="muted">${grid.rows.length}행 × ${grid.width}열 저장 중… (처음엔 구글 시트 편집 권한 확인 창이 뜹니다)</p>`;
      try {
        const link = await env.source.write(url, tab, grid);
        out.innerHTML = `<p class="msg"><b>저장했습니다.</b> 탭 <b>${esc(tab)}</b> · ${grid.rows.length}행 × ${grid.width}열<br><a href="${esc(link)}" target="_blank" rel="noopener">시트에서 열기 ↗</a></p>`;
      } catch (err) {
        // 팝업 닫기/취소는 오류가 아님
        if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') { out.innerHTML = '<p class="muted">권한 확인이 취소됐습니다.</p>'; return; }
        console.error('[시트 저장]', err);
        out.innerHTML = `<p class="warn">${esc(SM.gate.describe(err))}</p>`;
      }
    }

    function open() {
      if (!env.source.available) {
        D.open({ title: '구글 시트로 저장', body: '<p class="msg">로컬 연습 모드(?local=1)에서는 시트에 저장할 수 없습니다. 로그인한 상태에서 사용해 주세요.</p>', buttons: [{ label: '닫기' }] });
        return;
      }
      const st = env.store.getState();
      const url = (st.settings && st.settings.sheetSource && st.settings.sheetSource.url) || '';
      D.open({
        title: '구글 시트로 저장',
        wide: true,
        body: D.field('시트 주소 (가져오기에 쓰는 주소 그대로 두면 같은 파일에 저장)', D.input('url', url, 'url', 'placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=…"'))
          + `<p class="msg">저장 위치: 같은 시트 파일의 <b>${DEFAULT_TAB}</b> 탭 (없으면 새로 만듦)</p>`
          + '<p class="muted">이 탭의 내용은 매번 통째로 지우고 다시 그립니다. 원본 탭(주소의 탭)은 건드리지 않습니다. 저장한 탭은 보기용이며, 가져오기는 계속 원본 탭에서 합니다.</p>'
          + '<div class="sync-out"></div>',
        buttons: [{ label: '닫기' }, { label: '저장', kind: 'primary', onClick: (root) => { save(root); return false; } }],
      });
    }

    return { open };
  }

  SM.createSheetExport = createSheetExport;
})(window.SM = window.SM || {});
