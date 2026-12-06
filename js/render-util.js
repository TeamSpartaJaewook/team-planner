// 렌더 공용 유틸: 이스케이프, 색 대비, 날짜 헤더/셀 클래스
(function (SM) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  }

  /** 배경색에 맞는 글자색(밝은 배경 → 진한 글자) */
  function textColor(hex) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1f2328' : '#ffffff';
  }

  /**
   * 연속 셀을 병합처럼 보이게 하는 클래스
   * cont: 왼쪽 칸과 이어짐 / run: 오른쪽 칸과 이어짐(세로 구분선 숨김)
   */
  function runClass(joinPrev, joinNext) {
    return (joinPrev ? ' cont' : '') + (joinNext ? ' run' : '');
  }

  /** 날짜 셀 공통 클래스(휴무·오늘·월 시작) */
  function dayClass(iso, ctx) {
    let c = 'd';
    if (SM.model.isOffDay(iso, ctx.idx)) c += ' off';
    if (iso === ctx.today) c += ' today';
    if (iso.endsWith('-01')) c += ' ms';
    return c;
  }

  /** 헤더(월/일/요일) 3행 */
  function headerHtml(ctx, leftTitles) {
    const months = [];
    ctx.dates.forEach((iso) => {
      const key = iso.slice(0, 7);
      const last = months[months.length - 1];
      if (last && last.key === key) last.span++;
      else months.push({ key, span: 1 });
    });
    const left = leftTitles
      .map((t, i) => `<th class="l l${i + 1}" rowspan="3">${esc(t)}</th>`).join('');
    const monthRow = months.map((m) => {
      const [y, mo] = m.key.split('-');
      return `<th class="mh" colspan="${m.span}"><span>${y}년 ${Number(mo)}월</span></th>`;
    }).join('');
    const dayRow = ctx.dates.map((iso) => {
      const hol = ctx.idx.holidays.get(iso);
      const title = hol ? ` title="${esc(hol)}"` : '';
      return `<th class="${dayClass(iso, ctx)} dh"${title}>${Number(iso.slice(8))}</th>`;
    }).join('');
    const wdRow = ctx.dates.map((iso) =>
      `<th class="${dayClass(iso, ctx)} wh">${SM.date.WEEKDAYS[SM.date.weekday(iso)]}</th>`).join('');
    return `<thead><tr class="hr1">${left}${monthRow}</tr><tr class="hr2">${dayRow}</tr><tr class="hr3">${wdRow}</tr></thead>`;
  }

  /** 팀원 칩 */
  function memberChip(member, extra = '') {
    return `<span class="chip" style="background:${member.color};color:${textColor(member.color)}" ${extra}>${esc(member.name)}</span>`;
  }

  /** 팀원 점유 행의 날짜 셀들 */
  function occupancyCells(member, ctx) {
    const occ = ctx.idx.occupancy.get(member.id);
    const vac = ctx.idx.vacation.get(member.id);
    const isVac = (i) => i >= 0 && i < ctx.dates.length && vac.has(ctx.dates[i]);
    const isOn = (i) => i >= 0 && i < ctx.dates.length && !isVac(i) && (occ.get(ctx.dates[i]) || []).length > 0;
    return ctx.dates.map((iso, i) => {
      let cls = dayClass(iso, ctx);
      if (vac.has(iso)) {
        const label = isVac(i - 1) ? '' : '방학';
        return `<td class="${cls} vac${runClass(isVac(i - 1), isVac(i + 1))}" data-i="${i}" title="${esc(member.name)} 방학">${label}</td>`;
      }
      const list = occ.get(iso);
      if (!list || list.length === 0) return `<td class="${cls}" data-i="${i}"></td>`;
      cls += runClass(isOn(i - 1), isOn(i + 1));
      const title = list.map((a) => SM.model.assignmentTitle(a, ctx.idx)).join('\n');
      const many = list.length > 1;
      if (many) cls += ' many'; // 겹친 날: 숫자만 표시(테두리 없음)
      return `<td class="${cls} on" data-i="${i}" style="background:${member.color};color:${textColor(member.color)}" title="${esc(SM.date.label(iso))}\n${esc(title)}">${many ? list.length : ''}</td>`;
    }).join('');
  }

  /** 배정 행의 날짜 셀들 */
  function assignmentCells(a, ctx) {
    const member = ctx.idx.memberById.get(a.memberId);
    const days = new Set(a.days);
    const vac = ctx.idx.vacation.get(a.memberId);
    const has = (i) => i >= 0 && i < ctx.dates.length && days.has(ctx.dates[i]);
    return ctx.dates.map((iso, i) => {
      let cls = dayClass(iso, ctx);
      if (vac.has(iso)) cls += ' vac-bg';
      if (!days.has(iso)) return `<td class="${cls}" data-i="${i}"></td>`;
      cls += ' on' + runClass(has(i - 1), has(i + 1));
      // 이어진 구간은 첫 칸에만 이름 표시(병합처럼)
      const name = has(i - 1) ? '' : `<span class="run-lbl">${esc(member.name)}</span>`;
      return `<td class="${cls}" data-i="${i}" style="background:${member.color};color:${textColor(member.color)}">${name}</td>`;
    }).join('');
  }

  /** 반복 일정 행의 날짜 셀들 */
  function rotationCells(rot, ctx) {
    return ctx.dates.map((iso, i) => {
      const r = SM.model.rotationAt(rot, iso);
      let cls = dayClass(iso, ctx);
      if (!r) return `<td class="${cls}" data-i="${i}"></td>`;
      const next = i + 1 < ctx.dates.length ? SM.model.rotationAt(rot, ctx.dates[i + 1]) : null;
      cls += runClass(!r.isStart && i > 0, !!next && !next.isStart);
      const text = r.isStart || i === 0 ? `<span class="lbl">${esc(r.label)}</span>` : '';
      return `<td class="${cls} rot" data-i="${i}" style="background:${r.color}">${text}</td>`;
    }).join('');
  }

  SM.renderUtil = { esc, textColor, runClass, dayClass, headerHtml, memberChip, occupancyCells, assignmentCells, rotationCells };
})(window.SM = window.SM || {});
