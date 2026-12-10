// TC(테스트 케이스) 저장소: 일정 데이터(store.js)와 완전히 분리
// - 시트 가져오기/전체 교체(replaceAll)가 TC를 지우지 않도록 별도 컬렉션·별도 구독
// - TC 구독이 실패해도(보안 규칙 미배포 등) 일정 화면은 그대로 동작, TC 탭에만 오류 표시
//
// Firestore
//   tcs/{id}       목록용 문서(이미지 없음)
//   tcImages/{id}  사진 1장 = 문서 1개 { tcId, data(dataURL), createdBy } — 상세를 열 때만 읽음
//                  tcs.imageIds = 사진 문서 id 목록(없으면 예전 방식 `${tcId}_${i}`, i < imageCount)
//   tcComments/{id} 코멘트 { tcId, memberId, name, text, createdBy, createdAt } — 전체를 구독해 TC별로 묶음
//                  (구독 실패해도 TC 목록은 그대로, 코멘트 영역에만 오류 표시)
(function (SM) {
  'use strict';

  const STATUSES = [
    { id: 'open', name: '미처리' },
    { id: 'done', name: '처리완료' },
    { id: 'later', name: '나중에' },
    { id: 'pass', name: '패스' },
  ];
  const TYPES = ['버그', '개선', '요청', '기타'];
  const PRIORITIES = [
    { id: 'high', name: '높음' },
    { id: 'mid', name: '보통' },
    { id: 'low', name: '낮음' },
  ];
  const MAX_IMAGES = 5;
  const MAX_IMAGE_CHARS = 700000; // dataURL 길이 상한(Firestore 문서 1MiB 제한 아래로)

  const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
  const byOldest = (a, b) => (a.createdAt || 0) - (b.createdAt || 0);
  const MAX_COMMENT = 2000;

  /** TC의 사진 문서 id 목록 */
  function imageIdsOf(tc) {
    if (!tc) return [];
    if (Array.isArray(tc.imageIds)) return tc.imageIds;
    return Array.from({ length: tc.imageCount || 0 }, (_, i) => `${tc.id}_${i}`);
  }

  /** 이미지 파일 → 줄인 JPEG dataURL (긴 변 1600px부터, 상한을 넘으면 더 줄임) */
  async function compressImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`이미지를 읽을 수 없습니다: ${file.name || '붙여넣은 이미지'}`));
        el.src = url;
      });
      let max = 1600;
      let quality = 0.8;
      for (let i = 0; i < 8; i++) {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const g = canvas.getContext('2d');
        g.fillStyle = '#fff'; // 투명 PNG → JPEG 검은 배경 방지
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length <= MAX_IMAGE_CHARS) return data;
        max = Math.round(max * 0.8);
        quality = Math.max(0.5, quality - 0.08);
      }
      throw new Error('이미지가 너무 커서 줄이지 못했습니다');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** 공통: 구독자 관리 */
  class Base {
    constructor() {
      this._listeners = new Set();
      this._list = [];
      this._error = null;
      this._loaded = false;
      this._comments = new Map(); // tcId → [코멘트](오래된 순)
      this._commentError = null;
    }
    list() { return this._list; }
    comments(tcId) { return this._comments.get(tcId) || []; }
    commentCount(tcId) { return this.comments(tcId).length; }
    commentError() { return this._commentError; }
    _setComments(all) {
      const map = new Map();
      [...all].sort(byOldest).forEach((c) => {
        if (!map.has(c.tcId)) map.set(c.tcId, []);
        map.get(c.tcId).push(c);
      });
      this._comments = map;
    }
    error() { return this._error; }
    loaded() { return this._loaded; }
    subscribe(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
    _emit() { this._listeners.forEach((fn) => fn()); }
  }

  /** Firestore 실시간 공유 */
  class FirestoreTcStore extends Base {
    constructor(db, email) {
      super();
      this._db = db;
      this._email = email.toLowerCase();
      db.collection('tcs').onSnapshot((snap) => {
        this._list = snap.docs.map((d) => ({ ...d.data(), id: d.id })).sort(byNewest);
        this._error = null;
        this._loaded = true;
        this._emit();
      }, (err) => {
        console.error('[TC]', err);
        this._error = err;
        this._loaded = true;
        this._emit();
      });
      db.collection('tcComments').onSnapshot((snap) => {
        this._setComments(snap.docs.map((d) => ({ ...d.data(), id: d.id })));
        this._commentError = null;
        this._emit();
      }, (err) => {
        console.error('[TC 코멘트]', err);
        this._commentError = err;
        this._emit();
      });
    }

    addComment(tcId, c) {
      const text = String(c.text || '').trim().slice(0, MAX_COMMENT);
      if (!text) return Promise.reject(new Error('내용을 입력하세요'));
      return this._db.collection('tcComments').add({ tcId, memberId: c.memberId || '', name: c.name || '', text, createdBy: this._email, createdAt: Date.now() });
    }

    removeComment(id) { return this._db.collection('tcComments').doc(id).delete(); }

    /** 코멘트 삭제 가능: 쓴 사람 또는 관리자 */
    canDeleteComment(c, isAdmin) { return isAdmin || c.createdBy === this._email; }

    /** TC 등록: 사진 문서들을 먼저 쓰고 TC 문서를 쓴다(한 배치) */
    async add(tc, images) {
      const ref = this._db.collection('tcs').doc();
      const batch = this._db.batch();
      const imageIds = this._putImages(batch, ref.id, images);
      batch.set(ref, { ...tc, imageIds, imageCount: imageIds.length, createdBy: this._email, createdAt: Date.now() });
      await batch.commit();
      return ref.id;
    }

    /** 새 사진 문서들을 배치에 추가하고 id 목록 반환(사진 문서는 덮어쓰지 않고 항상 새로 만든다) */
    _putImages(batch, tcId, images) {
      return images.map((data) => {
        const ref = this._db.collection('tcImages').doc();
        batch.set(ref, { tcId, data, createdBy: this._email });
        return ref.id;
      });
    }

    /**
     * TC 수정: 내용 필드 + 사진(keepIds = 남길 기존 사진 id, added = 새 사진 dataURL)
     * 뺀 사진 문서는 삭제한다. 한 배치로 처리.
     */
    async update(id, fields, keepIds, added) {
      const tc = this._list.find((t) => t.id === id);
      if (!tc) throw new Error('TC가 없습니다');
      const batch = this._db.batch();
      imageIdsOf(tc).filter((x) => !keepIds.includes(x)).forEach((x) => batch.delete(this._db.collection('tcImages').doc(x)));
      const imageIds = [...keepIds, ...this._putImages(batch, id, added)];
      batch.update(this._db.collection('tcs').doc(id), { ...fields, imageIds, imageCount: imageIds.length, editedBy: this._email, editedAt: Date.now() });
      await batch.commit();
    }

    setStatus(id, status) {
      return this._db.collection('tcs').doc(id).update({ status, statusBy: this._email, statusAt: Date.now() });
    }

    async remove(id) {
      const tc = this._list.find((t) => t.id === id);
      const batch = this._db.batch();
      imageIdsOf(tc).forEach((x) => batch.delete(this._db.collection('tcImages').doc(x)));
      this.comments(id).forEach((c) => batch.delete(this._db.collection('tcComments').doc(c.id)));
      batch.delete(this._db.collection('tcs').doc(id));
      await batch.commit();
    }

    /** 사진 [{ id, data }] */
    async images(id) {
      const ids = imageIdsOf(this._list.find((t) => t.id === id));
      const snaps = await Promise.all(ids.map((x) => this._db.collection('tcImages').doc(x).get()));
      return snaps.filter((s) => s.exists).map((s) => ({ id: s.id, data: s.data().data }));
    }

    /** 수정·삭제 가능: 작성자 본인 또는 관리자(보안 규칙과 동일) */
    canEdit(tc, isAdmin) { return isAdmin || tc.createdBy === this._email; }
  }

  /** ?local=1: 이 브라우저에만 저장 */
  class LocalTcStore extends Base {
    constructor(key = 'sm_tc_v1') {
      super();
      this._key = key;
      const raw = JSON.parse(localStorage.getItem(key) || '{"tcs":[],"images":{}}');
      this._data = { tcs: raw.tcs || [], images: raw.images || {}, comments: raw.comments || [] };
      this._list = [...this._data.tcs].sort(byNewest);
      this._setComments(this._data.comments);
      this._loaded = true;
    }

    _save() {
      localStorage.setItem(this._key, JSON.stringify(this._data)); // 용량 초과 시 QuotaExceededError → 호출부에서 알림
      this._list = [...this._data.tcs].sort(byNewest);
      this._setComments(this._data.comments);
      this._emit();
    }

    addComment(tcId, c) {
      const text = String(c.text || '').trim().slice(0, MAX_COMMENT);
      if (!text) return Promise.reject(new Error('내용을 입력하세요'));
      const item = { id: SM.store.newId('cm'), tcId, memberId: c.memberId || '', name: c.name || '', text, createdBy: '', createdAt: Date.now() };
      this._data.comments.push(item);
      try { this._save(); } catch (err) { this._data.comments = this._data.comments.filter((x) => x !== item); return Promise.reject(err); }
      return Promise.resolve(item.id);
    }

    removeComment(id) {
      this._data.comments = this._data.comments.filter((x) => x.id !== id);
      this._save();
      return Promise.resolve();
    }

    canDeleteComment() { return true; }

    add(tc, images) {
      const id = SM.store.newId('tc');
      const imgs = images.map((data) => ({ id: SM.store.newId('img'), data }));
      this._data.tcs.push({ ...tc, id, imageIds: imgs.map((x) => x.id), imageCount: imgs.length, createdBy: '', createdAt: Date.now() });
      if (imgs.length) this._data.images[id] = imgs;
      try {
        this._save();
      } catch (err) {
        this._data.tcs = this._data.tcs.filter((t) => t.id !== id);
        delete this._data.images[id];
        throw err;
      }
      return Promise.resolve(id);
    }

    setStatus(id, status) {
      const tc = this._data.tcs.find((t) => t.id === id);
      if (!tc) return Promise.reject(new Error('TC가 없습니다'));
      Object.assign(tc, { status, statusAt: Date.now() });
      this._save();
      return Promise.resolve();
    }

    update(id, fields, keepIds, added) {
      const tc = this._data.tcs.find((t) => t.id === id);
      if (!tc) return Promise.reject(new Error('TC가 없습니다'));
      const before = { tc: { ...tc }, images: this._data.images[id] };
      const imgs = [...this._localImages(id).filter((x) => keepIds.includes(x.id)), ...added.map((data) => ({ id: SM.store.newId('img'), data }))];
      Object.assign(tc, fields, { imageIds: imgs.map((x) => x.id), imageCount: imgs.length, editedAt: Date.now() });
      this._data.images[id] = imgs;
      try {
        this._save();
      } catch (err) {
        Object.assign(tc, before.tc);
        this._data.images[id] = before.images;
        return Promise.reject(err);
      }
      return Promise.resolve();
    }

    /** 이 브라우저의 사진 [{id, data}] (예전 형식: dataURL 배열도 읽음) */
    _localImages(id) {
      return (this._data.images[id] || []).map((x, i) => (typeof x === 'string' ? { id: `${id}_${i}`, data: x } : x));
    }

    remove(id) {
      this._data.tcs = this._data.tcs.filter((t) => t.id !== id);
      delete this._data.images[id];
      this._data.comments = this._data.comments.filter((x) => x.tcId !== id);
      this._save();
      return Promise.resolve();
    }

    images(id) { return Promise.resolve(this._localImages(id)); }
    canEdit() { return true; }
  }

  SM.tc = { STATUSES, TYPES, PRIORITIES, MAX_IMAGES, compressImage, FirestoreTcStore, LocalTcStore };
})(window.SM = window.SM || {});
