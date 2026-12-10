// TC 탭: 목록(처리 상태 필터) · 등록/수정 팝업 · 상세 팝업(사진·처리 드롭다운)
// 팀원 누구나 등록·처리 가능(관리자 전용 아님). 사진은 목록에선 안 보이고 상세에서만 불러온다.
(function (SM) {
  'use strict';

  const D = SM.dialog;
  const esc = (s) => SM.renderUtil.esc(s);

  /**
   * @param app     startApp의 app(getIdx, isAdmin, myMemberId, toast)
   * @param store   SM.tc.FirestoreTcStore | LocalTcStore
   * @param ui      화면 상태(tcStatus 저장) / saveUi 저장 함수
   */
  function createTcView(app, store, ui, saveUi) {
    const T = SM.tc;
    const wrap = document.getElementById('tc-wrap');
    const statusName = (id) => (T.STATUSES.find((s) => s.id === id) || T.STATUSES[0]).name;
    const prioName = (id) => (T.PRIORITIES.find((p) => p.id === id) || { name: '' }).name;
    const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8))}`;

    /** 팀원 칩(삭제된 팀원이면 등록 당시 이름) */
    function who(memberId, fallback) {
      const m = memberId && app.getIdx().memberById.get(memberId);
      if (m) return SM.renderUtil.memberChip(m);
      return fallback ? `<span class="muted">${esc(fallback)}</span>` : '<span class="muted">—</span>';
    }

    function render() {
      const all = store.list();
      const cur = ui.tcStatus || 'all';
      const count = (id) => all.filter((t) => (t.status || 'open') === id).length;
      const chips = [{ id: 'all', name: '전체', n: all.length }, ...T.STATUSES.map((s) => ({ ...s, n: count(s.id) }))]
        .map((s) => `<button class="fchip${cur === s.id ? ' active' : ''}" data-tcf="${s.id}">${esc(s.name)} <b>${s.n}</b></button>`).join('');
      const list = cur === 'all' ? all : all.filter((t) => (t.status || 'open') === cur);

      let body;
      if (store.error()) {
        const denied = store.error().code === 'permission-denied';
        body = `<p class="tc-msg warn">${denied ? 'TC 데이터 권한이 아직 없습니다 — 관리자가 Firestore 보안 규칙(tcs·tcImages)을 배포해야 합니다.' : esc(SM.gate.describe(store.error()))}</p>`;
      } else if (!store.loaded()) {
        body = '<p class="tc-msg muted">불러오는 중…</p>';
      } else if (!list.length) {
        body = `<p class="tc-msg muted">${all.length ? '이 상태의 TC가 없습니다' : '등록된 TC가 없습니다 — ＋ TC 등록으로 추가하세요'}</p>`;
      } else {
        body = `<table class="tc-table"><thead><tr><th class="c-date">날짜</th><th class="c-type">타입</th><th class="c-prio">중요도</th><th>내용</th><th class="c-who">작성자</th><th class="c-who">담당자</th><th class="c-status">처리</th></tr></thead><tbody>${
          list.map((t) => {
            const st = t.status || 'open';
            const first = (t.content || '').split('\n')[0];
            const pic = t.imageCount ? `<span class="tc-pic" title="사진 ${t.imageCount}장">📷${t.imageCount}</span>` : '';
            const nc = store.commentCount(t.id);
            const cmt = nc ? `<span class="tc-cnt" title="코멘트 ${nc}개">[${nc}]</span>` : '';
            return `<tr class="tc-row st-${st}" data-tc="${t.id}">`
              + `<td class="c-date">${md(t.date)}</td>`
              + `<td class="c-type"><span class="tc-type t-${esc(t.type)}">${esc(t.type)}</span></td>`
              + `<td class="c-prio"><span class="tc-prio p-${esc(t.priority)}">${esc(prioName(t.priority))}</span></td>`
              + `<td class="c-content">${esc(first)}${cmt}${pic}</td>`
              + `<td class="c-who">${who(t.authorId, t.authorName)}</td>`
              + `<td class="c-who">${who(t.assigneeId, t.assigneeName)}</td>`
              + `<td class="c-status"><span class="tc-st st-${st}">${esc(statusName(st))}</span></td></tr>`;
          }).join('')}</tbody></table>`;
      }
      wrap.innerHTML = `<div class="tc-bar"><button class="btn primary" data-tc-add>＋ TC 등록</button><div class="filters">${chips}</div></div>${body}`;
    }

    // ---- 등록 / 수정 팝업 (같은 폼) ----
    /** @param {string} [editId] 있으면 그 TC 수정, 없으면 새 TC 등록 */
    async function openForm(editId) {
      const idx = app.getIdx();
      const t = editId ? store.list().find((x) => x.id === editId) : null;
      if (editId && !t) return;
      // 사진: 기존 것은 { id, data }, 새로 넣은 것은 { data } — 수정이면 기존 사진을 먼저 불러온다
      let images = [];
      if (t && t.imageCount) {
        try {
          images = await store.images(editId);
        } catch (err) {
          app.toast(`사진을 불러오지 못했습니다: ${err.message}`);
          return;
        }
      }
      const members = D.memberOptions(idx);
      const v = t || { authorId: app.myMemberId() || '', assigneeId: '', type: T.TYPES[0], priority: 'mid', content: '' };
      const label = t ? '저장' : '완료';
      D.open({
        title: t ? `TC 수정 · ${md(t.date)}` : 'TC 등록',
        wide: true,
        body: `<div class="row2">${D.field('작성자', D.select('author', [{ value: '', label: '— 선택 —' }, ...members], v.authorId || ''))}`
          + `${D.field('담당자', D.select('assignee', [{ value: '', label: '— 미지정 —' }, ...members], v.assigneeId || ''))}</div>`
          + `<div class="row2">${D.field('타입', D.select('type', T.TYPES.map((x) => ({ value: x, label: x })), v.type))}`
          + `${D.field('중요도', D.select('priority', T.PRIORITIES.map((p) => ({ value: p.id, label: p.name })), v.priority))}</div>`
          + D.field('TC 내용', `<textarea name="content" rows="6" placeholder="재현 방법·기대 결과·실제 결과 등 (첫 줄이 목록에 표시됩니다)">${esc(v.content)}</textarea>`)
          + `<div class="field"><span>사진 첨부 (최대 ${T.MAX_IMAGES}장 · 캡처 후 ⌘V 붙여넣기 가능)</span>`
          + '<input type="file" name="files" accept="image/*" multiple><div class="tc-thumbs"></div></div>',
        onMount(root) {
          const thumbs = root.querySelector('.tc-thumbs');
          const draw = () => {
            thumbs.innerHTML = images.map((img, i) => `<span class="tc-thumb"><img src="${img.data}" alt=""><button type="button" data-rm="${i}" title="빼기">×</button></span>`).join('');
          };
          draw();
          const addFiles = async (files) => {
            const imgs = [...files].filter((f) => f.type.startsWith('image/'));
            for (const f of imgs) {
              if (images.length >= T.MAX_IMAGES) { app.toast(`사진은 최대 ${T.MAX_IMAGES}장입니다`); break; }
              try {
                images.push({ data: await T.compressImage(f) });
              } catch (err) {
                app.toast(err.message);
              }
              draw();
            }
          };
          root.querySelector('[name="files"]').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
          root.addEventListener('paste', (e) => {
            const files = [...(e.clipboardData ? e.clipboardData.files : [])];
            if (!files.length) return;
            e.preventDefault();
            addFiles(files);
          });
          thumbs.addEventListener('click', (e) => {
            const b = e.target.closest('[data-rm]');
            if (!b) return;
            images.splice(Number(b.dataset.rm), 1);
            draw();
          });
          root.querySelector('[name="content"]').focus();
        },
        buttons: [
          { label: '취소' },
          {
            label,
            kind: 'primary',
            onClick(root) {
              const content = root.querySelector('[name="content"]').value.trim();
              if (!content) { app.toast('TC 내용을 입력하세요'); return false; }
              const authorId = D.val(root, 'author');
              if (!authorId) { app.toast('작성자를 선택하세요'); return false; }
              const assigneeId = D.val(root, 'assignee');
              const name = (id) => (id && idx.memberById.get(id) ? idx.memberById.get(id).name : '');
              const fields = { content, type: D.val(root, 'type'), priority: D.val(root, 'priority'),
                authorId, authorName: name(authorId), assigneeId, assigneeName: name(assigneeId) };
              const btn = root.querySelector('.btn.primary');
              btn.disabled = true;
              btn.textContent = '저장 중…';
              const job = t
                ? store.update(editId, fields, images.filter((x) => x.id).map((x) => x.id), images.filter((x) => !x.id).map((x) => x.data))
                : store.add({ ...fields, date: SM.date.today(), status: 'open' }, images.map((x) => x.data));
              job.then(() => {
                document.getElementById('dlg').close();
                app.toast(t ? 'TC를 수정했습니다' : 'TC를 등록했습니다');
                if (t) openDetail(editId);
              }).catch((err) => {
                console.error('[TC 저장]', err);
                btn.disabled = false;
                btn.textContent = label;
                app.toast(err.code === 'permission-denied' ? 'TC 저장 권한이 없습니다 (작성자·관리자만 수정 가능)'
                  : err.name === 'QuotaExceededError' ? '브라우저 저장 공간이 부족합니다 (사진을 줄이세요)' : `저장 실패: ${err.message}`);
              });
              return false; // 저장이 끝나면 닫는다
            },
          },
        ],
      });
    }

    /** 등록 당시 이름 대신 현재 팀원 이름(삭제된 팀원이면 등록 당시 이름) */
    function nameOf(memberId, fallback) {
      const m = memberId && app.getIdx().memberById.get(memberId);
      return m ? (m.fullName || m.name) : (fallback || '');
    }

    // ---- 복사(글 + 사진 카드) ----
    function copyTc(t, count, imagesP, root) {
      const btn = [...root.querySelectorAll('.btn')].find((b) => b.textContent === '복사');
      if (btn) btn.disabled = true;
      const info = {
        date: SM.date.label(t.date), type: t.type, priority: prioName(t.priority), status: statusName(t.status || 'open'),
        author: nameOf(t.authorId, t.authorName), assignee: nameOf(t.assigneeId, t.assigneeName), content: t.content,
      };
      SM.tcCopy.copy(info, count, imagesP).then((r) => {
        app.toast(r.images ? `복사했습니다 — 글 + 사진 ${r.images}장(한 장으로 합침)` : r.textOnly && count ? '글만 복사했습니다 (이 브라우저는 사진 복사를 지원하지 않음)' : '복사했습니다');
      }).catch((err) => {
        console.error('[TC 복사]', err);
        app.toast(`복사 실패: ${err.message}`);
      }).finally(() => { if (btn) btn.disabled = false; });
    }

    // ---- 코멘트(상세 팝업 아래, 오래된 순) ----
    const two = (n) => String(n).padStart(2, '0');
    function when(ms) {
      const d = new Date(ms || 0);
      return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
    }

    function mountComments(root, tcId) {
      const box = root.querySelector('.tc-cmts');
      const ta = root.querySelector('[name="comment"]');
      const addBtn = root.querySelector('[data-cmt-add]');

      function draw() {
        const list = store.comments(tcId);
        root.querySelector('.tc-cmt-n').textContent = list.length ? list.length : '';
        if (store.commentError()) {
          const denied = store.commentError().code === 'permission-denied';
          box.innerHTML = `<p class="warn">${denied ? '코멘트 권한이 아직 없습니다 — 관리자가 Firestore 보안 규칙(tcComments)을 배포해야 합니다.' : esc(store.commentError().message)}</p>`;
          return;
        }
        box.innerHTML = list.length ? list.map((c) => {
          const del = store.canDeleteComment(c, app.isAdmin()) ? `<button type="button" class="tc-cmt-del" data-cmt-del="${c.id}" title="코멘트 삭제">삭제</button>` : '';
          return `<div class="tc-cmt"><span class="tc-cmt-t">${esc(when(c.createdAt))}</span>`
            + `<b class="tc-cmt-w">${esc(nameOf(c.memberId, c.name) || '—')}</b>`
            + `<span class="tc-cmt-b">${esc(c.text)}</span>${del}</div>`;
        }).join('') : '<p class="muted tc-cmt-empty">아직 코멘트가 없습니다</p>';
      }

      function submit() {
        const text = ta.value.trim();
        if (!text || addBtn.disabled) return;
        const me = app.myMemberId();
        const m = me && app.getIdx().memberById.get(me);
        const email = app.access && app.access.email;
        const name = m ? m.name : (email ? email.split('@')[0] : '나');
        addBtn.disabled = true;
        store.addComment(tcId, { memberId: me || '', name, text }).then(() => {
          ta.value = '';
          box.scrollTop = box.scrollHeight;
        }).catch((err) => {
          console.error('[TC 코멘트]', err);
          app.toast(err.code === 'permission-denied' ? '코멘트 권한이 없습니다 (보안 규칙 배포 필요)' : `코멘트 실패: ${err.message}`);
        }).finally(() => { addBtn.disabled = false; ta.focus(); });
      }

      addBtn.addEventListener('click', submit);
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
      });
      // 삭제: 한 번 누르면 "삭제?"로 바뀌고 한 번 더 누르면 삭제
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cmt-del]');
        if (!b) return;
        if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = '삭제?'; return; }
        b.disabled = true;
        store.removeComment(b.dataset.cmtDel).catch((err) => {
          app.toast(err.code === 'permission-denied' ? '본인 코멘트만 지울 수 있습니다' : `삭제 실패: ${err.message}`);
          draw();
        });
      });

      draw();
      // 다른 사람이 단 코멘트도 실시간 반영. 창이 닫히거나 다른 창으로 바뀌면 구독 해제
      const dlg = document.getElementById('dlg');
      const off = store.subscribe(() => {
        if (!root.isConnected || !dlg.open) { off(); return; }
        draw();
      });
    }

    // ---- 상세 팝업 ----
    function openDetail(id) {
      const t = store.list().find((x) => x.id === id);
      if (!t) return;
      const st = t.status || 'open';
      const buttons = [];
      const editable = store.canEdit(t, app.isAdmin());
      const count = t.imageCount || (t.imageIds || []).length;
      let imagesP = null; // 상세 표시와 복사가 같은 사진 읽기를 같이 쓴다
      const loadImages = () => (imagesP = imagesP || store.images(id));
      if (editable) {
        buttons.push({ label: '삭제', kind: 'danger left', onClick: () => {
          D.confirm('TC 삭제', '이 TC와 첨부 사진을 삭제할까요? 되돌릴 수 없습니다.', '삭제', () => {
            store.remove(id).then(() => app.toast('TC를 삭제했습니다')).catch((err) => app.toast(`삭제 실패: ${err.message}`));
          });
          return false;
        } });
      }
      buttons.push({ label: '복사', onClick: (root) => { copyTc(t, count, loadImages(), root); return false; } });
      if (editable) buttons.push({ label: '수정', onClick: () => { openForm(id); return false; } });
      buttons.push({ label: '닫기' });
      D.open({
        title: `TC · ${md(t.date)}`,
        wide: true,
        body: '<dl class="tc-meta">'
          + `<dt>등록일</dt><dd>${esc(SM.date.label(t.date))}</dd>`
          + `<dt>타입</dt><dd><span class="tc-type t-${esc(t.type)}">${esc(t.type)}</span></dd>`
          + `<dt>중요도</dt><dd><span class="tc-prio p-${esc(t.priority)}">${esc(prioName(t.priority))}</span></dd>`
          + `<dt>작성자</dt><dd>${who(t.authorId, t.authorName)}</dd>`
          + `<dt>담당자</dt><dd>${who(t.assigneeId, t.assigneeName)}</dd></dl>`
          + D.field('처리', D.select('status', T.STATUSES.map((s) => ({ value: s.id, label: s.name })), st))
          + `<div class="field"><span>내용</span><div class="tc-content">${esc(t.content)}</div></div>`
          + (t.imageCount ? `<div class="field"><span>사진 ${t.imageCount}장</span><div class="tc-images"><p class="muted">불러오는 중…</p></div></div>` : '')
          + '<div class="field"><span>코멘트 <b class="tc-cmt-n"></b></span><div class="tc-cmts"></div>'
          + '<div class="tc-cmt-form"><textarea name="comment" rows="2" maxlength="2000" placeholder="코멘트 입력 — Enter 등록 · Shift+Enter 줄바꿈"></textarea>'
          + '<button type="button" class="btn primary" data-cmt-add>등록</button></div></div>',
        onMount(root) {
          mountComments(root, id);
          root.querySelector('[name="status"]').addEventListener('change', (e) => {
            const next = e.target.value;
            store.setStatus(id, next).then(() => app.toast(`처리: ${statusName(next)}`)).catch((err) => {
              e.target.value = st;
              app.toast(err.code === 'permission-denied' ? '처리 상태를 바꿀 권한이 없습니다' : `저장 실패: ${err.message}`);
            });
          });
          const box = root.querySelector('.tc-images');
          if (!box) return;
          loadImages().then((list) => {
            box.innerHTML = list.length ? list.map((img) => `<a href="#" class="tc-img" data-zoom><img src="${img.data}" alt="첨부 사진"></a>`).join('') : '<p class="muted">사진이 없습니다</p>';
          }).catch((err) => {
            box.innerHTML = `<p class="warn">사진을 불러오지 못했습니다: ${esc(err.message)}</p>`;
          });
          // 사진 클릭 = 원본 크기 토글
          box.addEventListener('click', (e) => {
            const a = e.target.closest('[data-zoom]');
            if (!a) return;
            e.preventDefault();
            a.classList.toggle('full');
          });
        },
        buttons,
      });
    }

    wrap.addEventListener('click', (e) => {
      if (e.target.closest('[data-tc-add]')) { openForm(); return; }
      const f = e.target.closest('[data-tcf]');
      if (f) { ui.tcStatus = f.dataset.tcf; saveUi(); render(); return; }
      const row = e.target.closest('[data-tc]');
      if (row) openDetail(row.dataset.tc);
    });
    store.subscribe(render);

    return { render };
  }

  SM.createTcView = createTcView;
})(window.SM = window.SM || {});
