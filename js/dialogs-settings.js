// 편집 창: 팀원 · 설정(기간·공휴일·반복 일정·작업 기준) · 데이터(내보내기/가져오기/초기화)
(function (SM) {
  'use strict';

  const D = SM.dialog;
  const esc = (s) => SM.renderUtil.esc(s);

  function createSettingsDialogs(app) {
    const A = app.actions;

    /** 팀원 삭제 확인(담당 일정도 함께 삭제). back 있으면 끝난 뒤 그 창(팀원 목록)으로 돌아감 */
    function confirmDeleteMember(memberId, back) {
      const st = app.getState();
      const m = st.members.find((x) => x.id === memberId);
      const count = st.assignments.filter((a) => a.memberId === memberId).length;
      const done = () => { if (back) { back(); return false; } return undefined; };
      D.open({
        title: '팀원 삭제',
        body: `<p class="msg">"${esc(m.name)}"을 팀원 목록에서 삭제할까요?${count ? ` 담당 ${count}건도 함께 지워집니다.` : ''} (⌘Z로 되돌릴 수 있음)</p>`,
        buttons: [{ label: '취소', onClick: done }, { label: '삭제', kind: 'danger', onClick: () => { A.deleteMember(memberId); return done(); } }],
      });
    }

    /** 팀원 추가/편집. back 있으면 저장·취소 뒤 그 창(팀원 목록)으로 돌아감 */
    function editMember(memberId, back) {
      const isNew = !memberId;
      const done = () => { if (back) { back(); return false; } return undefined; };
      const m = isNew ? { name: '', fullName: '', role: '', email: '', color: '#CCCCCC', vacationDays: [] }
        : app.getIdx().memberById.get(memberId);
      const vac = (m.vacationDays || []).length;
      D.open({
        title: isNew ? '팀원 추가' : '팀원 편집',
        body: `<div class="row2">${D.field('표시 이름(짧게)', D.input('name', m.name, 'text', 'placeholder="예: 민수"'))}`
          + `${D.field('전체 이름', D.input('fullName', m.fullName))}</div>`
          + `<div class="row2">${D.field('역할', D.input('role', m.role, 'text', 'placeholder="기획 / 개발 / 아트 …"'))}`
          + `${D.field('색', D.input('color', m.color, 'color'))}</div>`
          + D.field(`로그인 메일 (본인 일정 수정 권한 연결 · @${window.SM_ALLOWED_DOMAIN} 또는 허용 메일)`, D.input('email', m.email, 'email', `placeholder="이름@${window.SM_ALLOWED_DOMAIN}"`))
          + (isNew ? '' : `<p class="muted">방학 ${vac}일 — <b>사람별 보기</b>에서 이 팀원 첫 줄을 드래그해 등록/해제</p>`
            + '<div class="inline-btns"><button type="button" class="btn" data-move="-1">▲ 위로</button><button type="button" class="btn" data-move="1">▼ 아래로</button></div>'),
        onMount(root) {
          root.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => A.moveMember(memberId, Number(b.dataset.move))));
        },
        buttons: [
          ...(isNew ? [] : [{ label: '삭제', kind: 'danger left', onClick: () => { confirmDeleteMember(memberId, back); return false; } }]),
          { label: '취소', onClick: done },
          { label: isNew ? '추가' : '저장', kind: 'primary', onClick: (root) => {
            const email = D.val(root, 'email').toLowerCase();
            if (email && !app.access.isAllowedEmail(email)) { app.toast('회사 메일이 아니면 먼저 관리자 창에서 허용 메일로 추가해 주세요'); return false; }
            const dup = email && app.getState().members.some((x) => x.id !== memberId && (x.email || '').toLowerCase() === email);
            if (dup) { app.toast('이미 다른 팀원에게 연결된 메일입니다'); return false; }
            const f = { name: D.val(root, 'name') || '이름', fullName: D.val(root, 'fullName'), role: D.val(root, 'role'), email, color: D.val(root, 'color') };
            if (isNew) A.addMember(f); else A.updateMember(memberId, f);
            return done();
          } },
        ],
      });
    }

    function holidaysText(list) {
      return [...list].sort((a, b) => a.date.localeCompare(b.date)).map((h) => `${h.date} ${h.name}`).join('\n');
    }

    /** 'YYYY-MM-DD 이름' 줄 목록 파싱. 형식이 틀린 줄은 오류로 알림 */
    function parseHolidays(text) {
      const out = [];
      text.split('\n').map((l) => l.trim()).filter(Boolean).forEach((line) => {
        const mt = line.match(/^(\d{4}-\d{2}-\d{2})\s+(.+)$/);
        if (!mt) throw new SyntaxError(`공휴일 형식 오류: "${line}" (예: 2026-12-25 크리스마스)`);
        out.push({ date: mt[1], name: mt[2] });
      });
      return out;
    }

    function editSettings() {
      const s = app.getState().settings;
      const rot = s.rotations[0];
      D.open({
        title: '설정',
        wide: true,
        body: `<div class="row2">${D.field('표시 시작일', D.input('rangeStart', s.rangeStart, 'date'))}${D.field('표시 종료일', D.input('rangeEnd', s.rangeEnd, 'date'))}</div>`
          + D.field('공휴일 (한 줄에 "YYYY-MM-DD 이름")', `<textarea name="holidays" rows="7">${esc(holidaysText(s.holidays))}</textarea>`)
          + (rot ? `<div class="row3">${D.field('반복 일정 이름', D.input('rotName', rot.name))}${D.field('시작일', D.input('rotStart', rot.start, 'date'))}${D.field('주기(일)', D.input('rotPeriod', rot.periodDays, 'number', 'min="1"'))}</div>`
            + D.field('순환 라벨 (쉼표 구분)', D.input('rotLabels', rot.labels.join(', '))) : '')
          + D.field('작업 유형별 목표 작업시간 (한 줄에 "유형 = 기간")', `<textarea name="workTypes" rows="5">${esc(s.workTypes.map((w) => `${w.name} = ${w.duration}`).join('\n'))}</textarea>`),
        buttons: [
          { label: '취소' },
          { label: '저장', kind: 'primary', onClick: (root) => {
            let holidays;
            try {
              holidays = parseHolidays(root.querySelector('[name="holidays"]').value);
            } catch (err) {
              if (!(err instanceof SyntaxError)) throw err;
              app.toast(err.message);
              return false;
            }
            const workTypes = root.querySelector('[name="workTypes"]').value.split('\n').map((l) => l.trim()).filter(Boolean)
              .map((l) => { const [n, d] = l.split('=').map((x) => x.trim()); return { name: n, duration: d || '' }; });
            const next = { rangeStart: D.val(root, 'rangeStart'), rangeEnd: D.val(root, 'rangeEnd'), holidays, workTypes };
            if (next.rangeEnd < next.rangeStart) { app.toast('종료일이 시작일보다 빠릅니다'); return false; }
            if (rot) {
              const labels = D.val(root, 'rotLabels').split(',').map((x) => x.trim()).filter(Boolean);
              const colors = labels.map((_, i) => rot.colors[i % rot.colors.length]);
              next.rotations = [{ ...rot, name: D.val(root, 'rotName'), start: D.val(root, 'rotStart'), periodDays: Math.max(1, Number(D.val(root, 'rotPeriod'))), labels, colors }, ...s.rotations.slice(1)];
            }
            A.updateSettings(next);
          } },
        ],
      });
    }

    function exportJson() {
      const blob = new Blob([JSON.stringify(app.getState(), null, 1)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `schedule_${SM.date.today()}.json`;
      link.click();
      URL.revokeObjectURL(url);
    }

    function importJson(file) {
      file.text().then((text) => {
        let data;
        try {
          data = JSON.parse(text);
          app.store.replaceAll('JSON 가져오기', data);
          app.toast('가져오기 완료 (⌘Z로 되돌리기)');
        } catch (err) {
          if (!(err instanceof SyntaxError || err instanceof TypeError)) throw err;
          app.toast(`가져오기 실패: ${err.message}`);
        }
      });
    }

    function dataMenu() {
      const isLocal = app.access.mode === 'local';
      const admin = app.isAdmin();
      const msg = isLocal
        ? '현재 데이터는 <b>이 브라우저(localStorage)</b>에만 저장됩니다. 공유하려면 JSON으로 내보내 전달하세요.'
        : '데이터는 <b>Firestore</b>에 저장되어 팀원 모두에게 실시간으로 공유됩니다. JSON 내보내기로 백업할 수 있습니다.';
      const adminBtns = admin
        ? '<label class="btn">JSON 가져오기<input type="file" accept="application/json" data-import hidden></label>'
          + (window.SM_SEED ? '<button type="button" class="btn danger" data-reset>시트 초기 데이터로 되돌리기</button>' : '')
        : '';
      D.open({
        title: '데이터',
        body: `<p class="msg">${msg}</p><div class="inline-btns"><button type="button" class="btn" data-export>JSON 내보내기</button>${adminBtns}</div>`
          + (admin && !isLocal ? '<p class="muted">가져오기·되돌리기는 모든 팀원의 화면에 즉시 반영됩니다(⌘Z로 되돌리기 가능).</p>' : ''),
        onMount(root) {
          root.querySelector('[data-export]').addEventListener('click', exportJson);
          if (!admin) return;
          root.querySelector('[data-import]').addEventListener('change', (e) => {
            if (e.target.files[0]) importJson(e.target.files[0]);
            document.getElementById('dlg').close();
          });
          const reset = root.querySelector('[data-reset]');
          if (reset) reset.addEventListener('click', () => {
            D.confirm('초기화', '시트에서 가져온 초기 데이터로 되돌릴까요? (⌘Z로 되돌릴 수 있음)', '되돌리기', () => app.store.replaceAll('초기 데이터로 되돌리기', window.SM_SEED));
          });
        },
        buttons: [{ label: '닫기' }],
      });
    }

    /** 관리자 목록 편집(Firestore 모드 · 관리자만). 본인을 빼서 권한을 잃는 실수는 막는다 */
    function editAdmins() {
      const access = app.access;
      D.open({
        title: '관리자 · 접근 허용',
        body: '<p class="msg">관리자는 팀원·프로젝트·업무·담당 추가/삭제, 설정 변경을 할 수 있습니다. 그 외 로그인한 팀원은 <b>본인 일정</b>(담당 날짜·방학)만 수정할 수 있습니다. 본인 연결은 팀원 편집의 로그인 메일로 합니다.</p>'
          + D.field('관리자 메일 (한 줄에 하나)', `<textarea name="admins" rows="5">${esc(access.admins().join('\n'))}</textarea>`)
          + D.field(`회사 외 로그인 허용 메일 (한 줄에 하나 · @${window.SM_ALLOWED_DOMAIN}는 적지 않아도 됨)`, `<textarea name="allow" rows="4">${esc(access.allowlist().join('\n'))}</textarea>`)
          + '<p class="muted">허용 메일로 로그인한 사람도 회사 팀원과 같은 권한(보기 + 본인 일정 수정)을 가집니다.</p>',
        buttons: [
          { label: '취소' },
          { label: '저장', kind: 'primary', onClick: (root) => {
            const lines = (name) => root.querySelector(`[name="${name}"]`).value.split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean);
            const list = lines('admins');
            const allow = lines('allow');
            const badMail = [...list, ...allow].find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
            if (badMail) { app.toast(`메일 형식이 아닙니다: ${badMail}`); return false; }
            const company = (x) => x.endsWith(`@${window.SM_ALLOWED_DOMAIN}`);
            const outsider = list.find((x) => !company(x) && !allow.includes(x));
            if (outsider) { app.toast(`관리자로 지정하려면 허용 메일에도 넣어 주세요: ${outsider}`); return false; }
            if (!list.includes(access.email)) { app.toast('본인 메일을 빼면 관리자 권한을 잃습니다'); return false; }
            // 허용 목록 먼저 저장(외부 관리자가 규칙상 로그인 가능해야 하므로)
            access.setAllowlist(allow.filter((x) => !company(x))).then(() => access.setAdmins(list))
              .then(() => app.toast('관리자·허용 메일 저장됨')).catch((err) => app.toast(SM.gate.describe(err)));
          } },
        ],
      });
    }

    return { editMember, confirmDeleteMember, editSettings, dataMenu, editAdmins };
  }

  SM.createSettingsDialogs = createSettingsDialogs;
})(window.SM = window.SM || {});
