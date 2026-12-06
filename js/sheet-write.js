// 웹 데이터 → 시트 격자(원본 시트와 같은 배치). sheet-parse.js가 다시 읽을 수 있는 형식을 지킨다
//   1행 월 머리글(병합) · 2행 일 숫자 · 팀원 현황(점유 색·겹친 수·방학 병합) · [반복] 행 · 프로젝트 묶음
//   업무 행: C=업무명(매 행) · D=담당 전체 이름 · E=예상 일수 · 날짜 칸=짧은 이름+팀원 색
//   업무에 딸린 IN·서비스 기간은 그 업무의 별도 행(D 비움)에 둬서 담당 칸과 겹치지 않게 한다
(function (SM) {
  'use strict';

  const FIRST = 5; // F열부터 날짜
  const IN_COLOR = '#FF0000';
  const LIVE_COLOR = '#F9CB9C';
  const VAC_COLOR = '#434343';
  const OFF_COLOR = '#FCE8D6';

  /**
   * @param state 웹 상태
   * @returns { rows: [[{t, bg, center, clip, bold}]], merges: [{r0,r1,c0,c1}], width }
   */
  function buildGrid(state) {
    const idx = SM.model.buildIndex(state);
    const dates = SM.date.range(state.settings.rangeStart, state.settings.rangeEnd);
    const col = new Map(dates.map((d, i) => [d, FIRST + i]));
    const width = FIRST + dates.length;
    const rows = [];
    const merges = [];
    const newRow = () => { const r = Array.from({ length: width }, () => ({ t: '', bg: null })); rows.push(r); return r; };
    const set = (row, c, t, bg, extra) => Object.assign(row[c], { t: t || '', bg: bg || null }, extra || {});
    /** 같은 행에서 연속된 날짜 묶음 → [[시작 열, 끝 열(포함)]] */
    const runs = (days) => {
      const cs = days.map((d) => col.get(d)).filter((c) => c !== undefined).sort((a, b) => a - b);
      const out = [];
      cs.forEach((c) => { const last = out[out.length - 1]; if (last && last[1] === c - 1) last[1] = c; else out.push([c, c]); });
      return out;
    };
    const mergeRun = (r, c0, c1) => { if (c1 > c0) merges.push({ r0: r, r1: r + 1, c0, c1: c1 + 1 }); };

    // ---- 1~2행: 월·일 머리글 ----
    const h1 = newRow();
    const h2 = newRow();
    ['', '목표 작업시간', '방학', '작업자', '작업일'].forEach((t, c) => set(h2, c, t, null, { bold: true }));
    let monthStart = FIRST;
    dates.forEach((d, i) => {
      const c = FIRST + i;
      const off = SM.model.isOffDay(d, idx);
      set(h2, c, String(Number(d.slice(8))), off ? OFF_COLOR : null, { center: true });
      if (i === 0 || d.endsWith('-01')) {
        if (i > 0) mergeRun(0, monthStart, c - 1);
        monthStart = c;
        set(h1, c, `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월`, null, { bold: true });
      }
    });
    mergeRun(0, monthStart, width - 1);

    // ---- 팀원 현황(목표 작업시간은 B열에) ----
    const workTypes = state.settings.workTypes || [];
    const summaryCount = Math.max(idx.members.length, workTypes.length);
    for (let i = 0; i < summaryCount; i++) {
      const row = newRow();
      const r = rows.length - 1;
      const w = workTypes[i];
      if (w) set(row, 1, `${w.name} ${w.duration}`.trim());
      const m = idx.members[i];
      if (!m) continue;
      set(row, 3, m.name, m.color, { bold: true });
      const occ = idx.occupancy.get(m.id) || new Map();
      occ.forEach((list, d) => { const c = col.get(d); if (c !== undefined) set(row, c, list.length > 1 ? String(list.length) : '', m.color, { center: true }); });
      runs(m.vacationDays || []).forEach(([c0, c1]) => {
        for (let c = c0; c <= c1; c++) set(row, c, '', VAC_COLOR);
        set(row, c0, `${m.name} 방학`, VAC_COLOR);
        mergeRun(r, c0, c1);
      });
    }

    // ---- 반복 일정(없어도 구역 구분용 [반복] 행 1개) ----
    const rotations = state.settings.rotations || [];
    if (!rotations.length) set(newRow(), 1, '[반복] (없음)');
    rotations.forEach((rot) => {
      const row = newRow();
      const r = rows.length - 1;
      set(row, 1, rot.name.startsWith('[반복]') ? rot.name : `[반복] ${rot.name}`);
      let runStart = -1;
      dates.forEach((d, i) => {
        const at = SM.model.rotationAt(rot, d);
        if (!at) return;
        const c = FIRST + i;
        set(row, c, '', at.color);
        const startsHere = at.isStart || runStart < 0;
        if (startsHere) { if (runStart >= 0) mergeRun(r, runStart, c - 1); runStart = c; set(row, c, at.label, at.color, { center: true }); }
      });
      if (runStart >= 0) mergeRun(r, runStart, width - 1);
    });

    // ---- 프로젝트 ----
    idx.projects.forEach((p) => writeProject(p));

    function writeMarkers(row, r, markers) {
      markers.forEach((mk) => {
        const days = SM.date.range(mk.start, mk.end || mk.start);
        const cs = days.map((d) => col.get(d)).filter((c) => c !== undefined);
        if (!cs.length) return;
        const bg = mk.type === 'in' ? IN_COLOR : (mk.color || LIVE_COLOR);
        cs.forEach((c) => set(row, c, '', bg));
        set(row, cs[0], mk.label || (mk.type === 'in' ? 'IN' : '서비스 기간'), bg, { center: mk.type === 'in' });
        if (mk.type === 'live') mergeRun(r, cs[0], cs[cs.length - 1]);
      });
    }

    function writeProject(p) {
      const r0 = rows.length;
      const head = newRow();
      set(head, 1, [p.name, p.memo].filter(Boolean).join('\n'), p.color, { bold: true, clip: true });
      set(head, 3, p.category || '', p.color);
      [2, 4].forEach((c) => set(head, c, '', p.color));
      writeMarkers(head, r0, p.markers.filter((mk) => !mk.taskId));
      (idx.tasksByProject.get(p.id) || []).forEach((t) => {
        const list = idx.assignmentsByTask.get(t.id) || [];
        const taskMarks = p.markers.filter((mk) => mk.taskId === t.id);
        const lines = Math.max(list.length, taskMarks.length ? 0 : 1);
        for (let i = 0; i < lines; i++) {
          const row = newRow();
          [1, 2, 3, 4].forEach((c) => set(row, c, '', p.color));
          set(row, 2, t.name, p.color);
          const a = list[i];
          if (!a) continue;
          const m = idx.memberById.get(a.memberId);
          set(row, 3, m.fullName || m.name, p.color);
          if (a.estimateDays !== null && a.estimateDays !== undefined) set(row, 4, String(a.estimateDays), p.color, { center: true });
          a.days.forEach((d) => { const c = col.get(d); if (c !== undefined) set(row, c, m.name, m.color, { center: true }); });
        }
        if (taskMarks.length) {
          const row = newRow();
          [1, 3, 4].forEach((c) => set(row, c, '', p.color));
          set(row, 2, t.name, p.color);
          writeMarkers(row, rows.length - 1, taskMarks);
        }
      });
      if (rows.length - 1 > r0) merges.push({ r0, r1: rows.length, c0: 1, c1: 2 });
    }

    return { rows, merges, width };
  }

  const rgb = (hex) => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });

  /** 격자 → Sheets batchUpdate 요청(탭 비우기 → 크기·고정 → 값·색 → 병합 → 열 폭) */
  function toRequests(sheetId, grid) {
    const rows = grid.rows.map((row) => ({
      values: row.map((cell) => {
        const v = {};
        const f = {};
        if (cell.t) v.userEnteredValue = { stringValue: cell.t };
        if (cell.bg) f.backgroundColor = rgb(cell.bg);
        if (cell.center) f.horizontalAlignment = 'CENTER';
        if (cell.bold) f.textFormat = { bold: true };
        if (cell.clip) f.wrapStrategy = 'CLIP';
        if (Object.keys(f).length) v.userEnteredFormat = f;
        return v;
      }),
    }));
    const all = { sheetId };
    return [
      { unmergeCells: { range: all } },
      { updateCells: { range: all, fields: '*' } },
      { updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: grid.rows.length, columnCount: grid.width, frozenRowCount: 2, frozenColumnCount: FIRST } }, fields: 'gridProperties(rowCount,columnCount,frozenRowCount,frozenColumnCount)' } },
      { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows, fields: 'userEnteredValue,userEnteredFormat(backgroundColor,horizontalAlignment,textFormat,wrapStrategy)' } },
      ...grid.merges.map((m) => ({ mergeCells: { range: { sheetId, startRowIndex: m.r0, endRowIndex: m.r1, startColumnIndex: m.c0, endColumnIndex: m.c1 }, mergeType: 'MERGE_ALL' } })),
      ...[[0, 1, 16], [1, 2, 180], [2, 3, 110], [3, 4, 70], [4, 5, 44], [FIRST, grid.width, 26]].map(([a, b, px]) => (
        { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: a, endIndex: b }, properties: { pixelSize: px }, fields: 'pixelSize' } })),
    ];
  }

  SM.buildSheetGrid = buildGrid;
  SM.sheetGridRequests = toRequests;
})(window.SM = window.SM || {});
