// 시트에서 가져오기(관리자): 시트 주소 → 읽기 → 바뀌는 내용 미리보기 → 반영(⌘Z로 되돌리기 가능)
// 지난 동기화 때의 시트 내용(base)을 저장해 두고, 다음엔 '시트에서 바뀐 것'만 반영한다(sheet-merge.js)
(function (SM) {
  'use strict';

  const LOCAL_BASE = 'sm_sheet_base_v1';
  const esc = (s) => SM.renderUtil.esc(s);

  /** base 저장소: Firestore meta/sheetSync(관리자만) 또는 이 브라우저(localStorage) */
  function createSheetBase(db, email) {
    if (!db) {
      return {
        load: () => Promise.resolve(JSON.parse(localStorage.getItem(LOCAL_BASE) || 'null')),
        save: (rec) => Promise.resolve(localStorage.setItem(LOCAL_BASE, JSON.stringify(rec))),
      };
    }
    const ref = db.doc('meta/sheetSync');
    return {
      async load() {
        const snap = await ref.get();
        if (!snap.exists) return null;
        const d = snap.data();
        return { url: d.url, at: d.at, by: d.by, parsed: JSON.parse(d.json) };
      },
      // 중첩 배열 제약을 피하려고 파싱 결과는 JSON 문자열로 저장
      save: (rec) => ref.set({ url: rec.url, at: rec.at, by: email, json: JSON.stringify(rec.parsed) }),
    };
  }

  /** 같은 시트·탭인지(다른 시트면 base를 쓰지 않음) */
  function sameSheet(a, b) {
    const x = SM.sheetSource.parseUrl(a);
    const y = SM.sheetSource.parseUrl(b);
    return !!x && !!y && x.id === y.id && x.gid === y.gid;
  }

  const ROWS = [
    ['팀원', (s) => `추가 ${s.memberAdd}`],
    ['방학', (s) => `+${s.vacAdd} / −${s.vacDel}일`],
    ['프로젝트', (s) => `추가 ${s.projectAdd} · 수정 ${s.projectUpd} · 삭제 ${s.projectDel}`],
    ['업무', (s) => `추가 ${s.taskAdd} · 삭제 ${s.taskDel}`],
    ['담당', (s) => `추가 ${s.assignAdd} · 삭제 ${s.assignDel}`],
    ['일정 칸', (s) => `+${s.cellAdd} / −${s.cellDel}일`],
    ['IN·서비스 기간', (s) => `추가 ${s.markerAdd} · 수정 ${s.markerUpd} · 삭제 ${s.markerDel}`],
  ];

  function listHtml(title, items) {
    if (!items.length) return '';
    return `<details class="sync-list"><summary>${esc(title)} ${items.length}건</summary><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
  }

  function previewHtml(title, result, parsed, rec, hasBase) {
    const s = result.summary;
    const last = rec ? `지난 동기화: ${esc(rec.at.slice(0, 16).replace('T', ' '))}${rec.by ? ` (${esc(rec.by)})` : ''}` : '처음 연결하는 시트입니다. 시트 내용으로 맞추고, 웹에만 있는 항목은 그대로 둡니다.';
    const table = ROWS.map(([k, f]) => `<tr><th>${k}</th><td>${f(s)}</td></tr>`).join('');
    const btn = result.changed
      ? '<button type="button" class="btn primary" data-apply>이대로 반영</button>'
      : '<p class="msg"><b>바뀐 내용이 없습니다.</b></p>';
    return `<p class="msg">탭 <b>${esc(title)}</b> · 프로젝트 ${parsed.projects.length}개 읽음<br><span class="muted">${hasBase ? last : (rec ? '다른 시트로 바뀌어 처음 연결처럼 반영합니다.' : last)}</span></p>`
      + `<table class="sync-table">${table}</table>`
      + listHtml('시트에서 해석 못 한 칸', parsed.unmatched)
      + listHtml('반영하지 않은 항목', result.skipped)
      + `<div class="inline-btns">${btn}</div>`;
  }

  /**
   * @param env { store, source(sheet-source), base(createSheetBase), defaults(새 설정 기본값), onApplied? }
   */
  function createSheetSync(env) {
    const D = SM.dialog;

    async function apply(url, parsed, result, out) {
      out.querySelector('[data-apply]').disabled = true;
      result.state.settings.sheetSource = { url };
      await env.store.replaceAll('시트에서 가져오기', result.state);
      // 웹 반영이 끝난 뒤에만 기준(base)을 갱신: 실패하면 다음에 같은 변경을 다시 반영
      await env.base.save({ url, parsed, at: new Date().toISOString() });
      document.getElementById('dlg').close();
      if (env.onApplied) env.onApplied(result);
    }

    let last = null; // 마지막으로 읽은 시트 { url, title, parsed, rec } → 체크박스만 바꾸면 다시 읽지 않고 미리보기만 갱신

    /** 읽은 시트로 미리보기: 체크박스에 따라 변경분 반영 / 완전 덮어쓰기 */
    async function show(root) {
      const out = root.querySelector('.sync-out');
      const { url, title, parsed, rec } = last;
      const state = env.store.getState();
      let result;
      if (root.querySelector('[name="overwrite"]').checked) {
        result = SM.overwriteSheet(state, parsed, env.defaults);
        out.innerHTML = SM.overwritePreviewHtml(title, result, parsed);
      } else {
        const hasBase = !!rec && sameSheet(rec.url, url);
        result = SM.mergeSheet(state, hasBase ? rec.parsed : null, parsed, env.defaults);
        out.innerHTML = previewHtml(title, result, parsed, rec, hasBase);
        if (!result.changed) { await env.base.save({ url, parsed, at: new Date().toISOString() }); return; }
      }
      out.querySelector('[data-apply]').addEventListener('click', () => {
        apply(url, parsed, result, out).catch((err) => { out.innerHTML = `<p class="warn">반영 실패: ${esc(SM.gate.describe(err))}</p>`; });
      });
    }

    async function load(root) {
      const out = root.querySelector('.sync-out');
      const url = D.val(root, 'url');
      out.innerHTML = '<p class="muted">시트 읽는 중… (처음엔 구글 권한 확인 창이 뜹니다)</p>';
      try {
        const { title, grid } = await env.source.read(url);
        const parsed = SM.parseSheet(grid, env.store.getState().members || []);
        last = { url, title, parsed, rec: await env.base.load() };
        await show(root);
      } catch (err) {
        // 팝업 닫기/취소는 오류가 아님
        if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') { out.innerHTML = '<p class="muted">권한 확인이 취소됐습니다.</p>'; return; }
        console.error('[시트 가져오기]', err);
        out.innerHTML = `<p class="warn">${esc(SM.gate.describe(err))}</p>`;
      }
    }

    function open() {
      if (!env.source.available) {
        D.open({ title: '구글 시트에서 가져오기', body: '<p class="msg">로컬 연습 모드(?local=1)에서는 시트를 읽을 수 없습니다. 로그인한 상태에서 사용해 주세요.</p>', buttons: [{ label: '닫기' }] });
        return;
      }
      const st = env.store.getState();
      const url = (st.settings && st.settings.sheetSource && st.settings.sheetSource.url) || '';
      D.open({
        title: '구글 시트에서 가져오기',
        wide: true,
        body: D.field('시트 주소 (탭을 연 상태의 주소 그대로)', D.input('url', url, 'url', 'placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=…"'))
          + '<p class="muted">기본: 시트에서 바뀐 칸만 반영하고, 웹에서만 고친 내용은 유지합니다. 반영 후 ⌘Z로 되돌릴 수 있습니다.</p>'
          + '<label class="tgl"><input type="checkbox" name="overwrite"> 완전 덮어쓰기 (변경분이 아니라 시트 내용 그대로 현재 데이터를 교체)</label>'
          + '<div class="sync-out"></div>',
        onMount(root) {
          last = null;
          root.querySelector('[name="overwrite"]').addEventListener('change', () => { if (last) show(root); });
        },
        buttons: [{ label: '닫기' }, { label: '시트 읽기', kind: 'primary', onClick: (root) => { load(root); return false; } }],
      });
    }

    return { open, source: env.source };
  }

  SM.createSheetBase = createSheetBase;
  SM.createSheetSync = createSheetSync;
})(window.SM = window.SM || {});
