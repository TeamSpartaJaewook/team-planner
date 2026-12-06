// 시트 격자 → 이름 기준 일정 모델 (sheet-merge.js가 웹 데이터와 맞춰 반영)
// 시트 규칙
//   1~2행: 월 머리글(예 "2026년 8월") + 일 숫자 → 열별 날짜
//   팀원 현황: 날짜 머리글 아래 ~ [반복] 행 위, D열=짧은 이름, D열 배경=팀원 색, 병합 칸·'방학' 글자=방학
//   프로젝트: [반복] 행 아래부터. B열(병합 묶음)=프로젝트, 묶음 첫 행=서비스 행(IN·서비스 기간)
//   업무 행: C열=업무명(없으면 D열 '개발'→개발, 그 외 '작업'), D열=담당 전체 이름, E열=예상 일수
//   날짜 칸: 팀원 짧은 이름=작업일 · 'IN'=IN · 글자 있는 병합 칸=서비스 기간 · 글자 없이 D열 담당자 색=작업일
(function (SM) {
  'use strict';

  const MONTH_RE = /(\d{4})\s*년\s*(\d{1,2})\s*월/;
  const B = 1;
  const C = 2;
  const D = 3;
  const E = 4;

  function colName(c) {
    let s = '';
    for (let i = c + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }

  const pad = (n) => String(n).padStart(2, '0');

  /** 월·일 머리글 → 열별 날짜('YYYY-MM-DD') */
  function readDates(grid, txt) {
    let hr = -1;
    for (let r = 0; r < Math.min(5, grid.rows.length) && hr < 0; r++) {
      if ((grid.rows[r] || []).some((cell) => MONTH_RE.test(cell.t))) hr = r;
    }
    if (hr < 0) throw new Error('날짜 머리글(예: 2026년 8월)을 찾지 못했습니다');
    const dates = [];
    let y = 0;
    let m = 0;
    let prev = 0;
    const width = Math.max(grid.rows[hr].length, (grid.rows[hr + 1] || []).length);
    for (let c = 0; c < width; c++) {
      const mm = MONTH_RE.exec(txt(hr, c));
      if (mm) { y = Number(mm[1]); m = Number(mm[2]); prev = 0; }
      const d = Number(txt(hr + 1, c));
      if (!y || !Number.isInteger(d) || d < 1 || d > 31) continue;
      if (d < prev) { m += 1; if (m > 12) { m = 1; y += 1; } } // 머리글 없이 달이 넘어간 경우
      prev = d;
      dates[c] = `${y}-${pad(m)}-${pad(d)}`;
    }
    return { dates, dayRow: hr + 1 };
  }

  /**
   * @param grid { rows: [[{t, bg}]], merges: [{r0, r1, c0, c1}] }
   * @param known 웹에 이미 있는 팀원 [{name, fullName}] (시트 팀원 현황에 없는 이름 해석용)
   */
  function parseSheet(grid, known = []) {
    const txt = (r, c) => { const row = grid.rows[r]; return row && row[c] ? row[c].t : ''; };
    const bg = (r, c) => { const row = grid.rows[r]; return row && row[c] ? row[c].bg : null; };
    const { dates, dayRow } = readDates(grid, txt);
    const mergeAt = new Map(); // "r,c" → 병합(덮인 모든 칸)
    grid.merges.forEach((mg) => {
      for (let r = mg.r0; r < mg.r1; r++) for (let c = mg.c0; c < mg.c1; c++) mergeAt.set(`${r},${c}`, mg);
    });
    const span = (mg) => dates.slice(mg.c0, mg.c1).filter(Boolean);

    // ---- 구역 나누기 ----
    const rowCount = grid.rows.length;
    let firstService = -1;
    for (let r = dayRow + 1; r < rowCount && firstService < 0; r++) if (txt(r, D).includes('서비스')) firstService = r;
    let firstRot = -1;
    let lastRot = -1;
    for (let r = dayRow + 1; r < (firstService < 0 ? rowCount : firstService); r++) {
      if (txt(r, B).startsWith('[반복]')) { if (firstRot < 0) firstRot = r; lastRot = r; }
    }
    const projStart = lastRot >= 0 ? lastRot + 1 : firstService;
    if (projStart < 0) throw new Error('프로젝트 구역을 찾지 못했습니다([반복] 행 또는 D열 "서비스" 행 필요)');
    const summaryEnd = firstRot >= 0 ? firstRot : projStart;

    // ---- 팀원 ----
    const members = [];
    const byName = new Map();
    const addMember = (name, color, fullName = '') => {
      const m = { name, fullName, color, vacationDays: new Set() };
      members.push(m);
      byName.set(name, m);
      return m;
    };
    for (let r = dayRow + 1; r < summaryEnd; r++) {
      const name = txt(r, D);
      if (!name || byName.has(name)) continue;
      const m = addMember(name, bg(r, D));
      dates.forEach((iso, c) => {
        if (!iso) return;
        const mg = mergeAt.get(`${r},${c}`);
        if ((mg && mg.c1 - mg.c0 > 1) || txt(r, c).includes('방학')) m.vacationDays.add(iso);
      });
    }
    const knownList = known.map((k) => ({ name: k.name, fullName: k.fullName || '' }));
    const resolveFull = (full) => {
      if (!full) return null;
      const pool = [...members, ...knownList];
      const hit = pool.find((m) => m.name === full || m.fullName === full || (m.name.length >= 2 && full.endsWith(m.name)));
      if (!hit) return null;
      if (!byName.has(hit.name)) return addMember(hit.name, null, hit.fullName || (full !== hit.name ? full : ''));
      const m = byName.get(hit.name);
      if (!m.fullName && full !== m.name) m.fullName = full; // 현황 행 팀원의 전체 이름 채우기
      return m;
    };
    const fullNames = new Set();
    for (let r = projStart; r < rowCount; r++) fullNames.add(txt(r, D));
    /** 날짜 칸 이름 → 팀원(현황에 없으면 D열 전체 이름 끝자리로 찾아 새로 추가) */
    const memberOf = (name, cellBg) => {
      if (byName.has(name)) return byName.get(name);
      const k = knownList.find((x) => x.name === name);
      if (k) return addMember(name, null, k.fullName);
      const full = [...fullNames].find((f) => f.length > name.length && f.endsWith(name));
      return full ? addMember(name, cellBg, full) : null;
    };

    // ---- 프로젝트 ----
    const projects = [];
    const unmatched = [];
    const rowHasText = (r) => (grid.rows[r] || []).some((cell) => cell.t);
    let r = projStart;
    while (r < rowCount) {
      const bMerge = mergeAt.get(`${r},${B}`);
      if (!txt(r, B) || (bMerge && bMerge.r0 !== r)) { r += 1; continue; } // 묶음 밖 빈 B열 행은 건너뜀
      let end = bMerge ? bMerge.r1 - 1 : r;
      while (!bMerge && end + 1 < rowCount && !txt(end + 1, B) && !mergeAt.get(`${end + 1},${B}`) && rowHasText(end + 1)) end += 1;
      projects.push(parseProject(r, end));
      r = end + 1;
    }

    function parseProject(r0, r1) {
      const lines = txt(r0, B).split('\n').map((s) => s.trim()).filter(Boolean);
      const p = { name: lines[0].replace(/[\s-]+$/, ''), color: bg(r0, B), category: txt(r0, D), memo: lines.slice(1).join('\n'), markers: [], tasks: [] };
      const taskOf = (name) => {
        let t = p.tasks.find((x) => x.name === name);
        if (!t) { t = { name, assigns: [] }; p.tasks.push(t); }
        return t;
      };
      const assignOf = (t, member) => {
        let a = t.assigns.find((x) => x.member === member.name);
        if (!a) { a = { member: member.name, days: new Set(), estimateDays: null }; t.assigns.push(a); }
        return a;
      };
      for (let row = r0; row <= r1; row++) {
        const service = row === r0;
        const dText = txt(row, D);
        const task = service ? null : taskOf(txt(row, C) || (dText === '개발' ? '개발' : '작업'));
        const dMember = service ? null : resolveFull(dText);
        let touched = false;
        dates.forEach((iso, c) => {
          if (!iso) return;
          const mg = mergeAt.get(`${row},${c}`);
          if (mg && (mg.r0 !== row || mg.c0 !== c)) return; // 병합의 나머지 칸
          const t = txt(row, c);
          if (mg && mg.c1 - mg.c0 > 1) {
            const days = span(mg);
            if (t && !t.includes('방학')) p.markers.push({ type: 'live', start: days[0], end: days[days.length - 1], label: t, color: bg(row, c), task: task && task.name });
            return;
          }
          if (!t) {
            if (task && dMember && dMember.color && bg(row, c) === dMember.color) { assignOf(task, dMember).days.add(iso); touched = true; }
            return;
          }
          if (t === 'IN') { p.markers.push({ type: 'in', start: iso, end: iso, label: 'IN', color: null, task: task && task.name }); return; }
          if (t.includes('방학')) return;
          const member = memberOf(t, bg(row, c));
          if (member && task) { assignOf(task, member).days.add(iso); touched = true; return; }
          if (member) return;
          const cellBg = bg(row, c);
          // 팀원 색이 아닌 배경의 글자 = 하루짜리 서비스 기간(병합할 수 없어서), 그 외는 해석 불가
          if (cellBg && !members.some((m) => m.color === cellBg)) p.markers.push({ type: 'live', start: iso, end: iso, label: t, color: cellBg, task: task && task.name });
          else unmatched.push(`${colName(c)}${row + 1}=${t}`);
        });
        if (!task || !dMember) continue;
        if (!touched) assignOf(task, dMember); // 날짜 없는 배정(자리만)
        const est = parseInt(txt(row, E), 10);
        if (Number.isInteger(est)) assignOf(task, dMember).estimateDays = est;
      }
      p.tasks.forEach((t) => t.assigns.forEach((a) => { a.days = [...a.days].sort(); }));
      return p;
    }

    members.forEach((m) => { m.vacationDays = [...m.vacationDays].sort(); m.fullName = m.fullName || m.name; });
    const all = dates.filter(Boolean);
    return { members, projects, unmatched, dateMin: all[0], dateMax: all[all.length - 1] };
  }

  SM.parseSheet = parseSheet;
})(window.SM = window.SM || {});
