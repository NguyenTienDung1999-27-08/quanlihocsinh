import {
  loginWithGoogle,
  checkRedirectResult,
  loginWithEmail,
  registerStudentAccount,
  sendResetPassword,
  logoutUser,
  onAuthChange,
  getStaffPermission,
  getStudentByEmail,
  getPendingByEmail,
  subscribeToStudentDoc,
  subscribeStudentPortalCollections,
  subscribeTeacherCollections,
  loadPublicBootstrap,
  loadClassesList,
  loadTeacherPortalData,
  loadStudentPortalData,
  saveSettings,
  updateCurrentUserProfile,
  setOrUpdatePassword,
  upsertStaffPermission,
  deleteStaffPermission,
  createLevel,
  deleteLevel,
  createClass,
  deleteClass,
  addStudent,
  deleteStudent,
  addPendingStudent,
  deletePendingStudent,
  createAssignment,
  updateAssignment,
  deleteAssignment as deleteAssignmentDoc,
  deleteSubmissionsByAssignment,
  saveSubmission,
  saveAttendance,
  uploadAudioToCloudinary,
  uploadImageToCloudinary,
  saveBrandingConfig,
  subscribeBrandingConfig,
  saveVocabConfig,
  subscribeVocabConfig,
  saveVocabGame,
  deleteVocabGameDoc,
  subscribeVocabLivePlayers,
  upsertVocabLivePlayer
} from './firebase-service.js';

const AGY_SESSION_CACHE_KEY = 'tacv_session_cache_v1';
const AGY_BRAND_CACHE_KEY = 'tacv_brand_cache_v1';

function applyBrandingData(b) {
  if (!b || typeof b !== 'object') return;
  if (b.brandAvatarUrl !== undefined) window.APP_SETTINGS.brandAvatarUrl = b.brandAvatarUrl || '';
  if (b.brandBannerUrl !== undefined) window.APP_SETTINGS.brandBannerUrl = b.brandBannerUrl || '';
  if (b.showStudentBanner !== undefined) window.APP_SETTINGS.showStudentBanner = b.showStudentBanner !== false;
  if (typeof window.applyBrandingUI === 'function') window.applyBrandingUI();
  try {
    localStorage.setItem(AGY_BRAND_CACHE_KEY, JSON.stringify({
      brandAvatarUrl: window.APP_SETTINGS.brandAvatarUrl || '',
      brandBannerUrl: window.APP_SETTINGS.brandBannerUrl || '',
      showStudentBanner: window.APP_SETTINGS.showStudentBanner !== false
    }));
  } catch (_) {}
}

try {
  const _rawBr = localStorage.getItem(AGY_BRAND_CACHE_KEY);
  if (_rawBr) applyBrandingData(JSON.parse(_rawBr));
} catch (_) {}

const replaceArr = (arr, next) => {
  if (!Array.isArray(arr)) return;
  arr.length = 0;
  if (Array.isArray(next)) arr.push(...next);
};

function clearSessionCache() {
  try { localStorage.removeItem(AGY_SESSION_CACHE_KEY); } catch (_) {}
}

let _firestoreDataReady = false;

function saveSessionCache() {
  try {
    if (!_firestoreDataReady || !window.state?.userRole || !window.state?.userEmail) return;
    const payload = {
      ts: Date.now(),
      user: {
        role: window.state.userRole,
        userName: window.state.userName || '',
        userEmail: window.state.userEmail || '',
        userPhone: window.state.userPhone || '',
        stuClassId: window.state.stuClassId || '',
        currentStudent: window.state.currentStudent || null
      },
      data: {
        LEVELS: window.LEVELS || [],
        CLASSES: window.CLASSES || [],
        ASSIGNMENTS: window.ASSIGNMENTS || [],
        VOCAB_GAMES: window.VOCAB_GAMES || [],
        STUDENTS: window.STUDENTS || [],
        PENDING_STUDENTS: window.PENDING_STUDENTS || [],
        SUBMISSIONS: window.SUBMISSIONS || [],
        ATTENDANCE_LOGS: window.ATTENDANCE_LOGS || [],
        vocabMusicUrl: window.APP_SETTINGS?.vocabMusicUrl || ''
      }
    };
    localStorage.setItem(AGY_SESSION_CACHE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

function restoreSessionFromCache() {
  try {
    const raw = localStorage.getItem(AGY_SESSION_CACHE_KEY);
    if (!raw) return false;
    const cached = JSON.parse(raw);
    const u = cached?.user;
    const d = cached?.data;
    if (!u || !u.role || !u.userEmail || !d) return false;

    if (Array.isArray(d.LEVELS)) replaceArr(window.LEVELS, d.LEVELS);
    if (Array.isArray(d.CLASSES)) replaceArr(window.CLASSES, d.CLASSES);
    if (Array.isArray(d.ASSIGNMENTS)) replaceArr(window.ASSIGNMENTS, d.ASSIGNMENTS);
    if (Array.isArray(d.VOCAB_GAMES)) replaceArr(window.VOCAB_GAMES, d.VOCAB_GAMES);
    if (Array.isArray(d.STUDENTS)) replaceArr(window.STUDENTS, d.STUDENTS);
    if (Array.isArray(d.PENDING_STUDENTS)) replaceArr(window.PENDING_STUDENTS, d.PENDING_STUDENTS);
    if (Array.isArray(d.SUBMISSIONS)) replaceArr(window.SUBMISSIONS, d.SUBMISSIONS);
    if (Array.isArray(d.ATTENDANCE_LOGS)) {
      ATTENDANCE_DOCS = d.ATTENDANCE_LOGS;
      replaceArr(window.ATTENDANCE_LOGS, d.ATTENDANCE_LOGS);
    }
    if (d.vocabMusicUrl !== undefined) window.APP_SETTINGS.vocabMusicUrl = d.vocabMusicUrl || '';

    window.state.userRole = u.role;
    window.state.userName = u.userName || u.userEmail;
    window.state.userEmail = u.userEmail;
    window.state.userPhone = u.userPhone || '';
    window.state.stuClassId = u.stuClassId || '';
    window.state.currentStudent = u.currentStudent || null;
    if (window.LEVELS.length && !window.LEVELS.some(l => l.id === window.state.selectedLevelId)) {
      window.state.selectedLevelId = window.LEVELS[0].id;
    }

    recomputeDerivedStats();
    if (u.role === 'student' && u.currentStudent) {
      const me = window.STUDENTS.find(x => String(x.id) === String(u.currentStudent.id));
      if (me) window.state.currentStudent = me;
    }

    document.getElementById('authBootOverlay')?.classList.add('hidden');
    document.getElementById('authSplash')?.classList.add('hidden');
    document.getElementById('loginView')?.classList.add('hidden');
    showLoggedInShell(u.role === 'student' ? 'student' : 'teacher');
    return true;
  } catch (_) {
    return false;
  }
}

let unsubscribeStudentDoc = null;
let unsubscribeStudentPortal = null;
let unsubscribeTeacherAll = null;
let unsubscribeVocabLive = null;
let unsubscribeVocabConfig = null;
let unsubscribeBranding = null;
let currentAuthUser = null;
let ATTENDANCE_DOCS = [];
window.ATTENDANCE_LOGS = window.ATTENDANCE_LOGS || [];
window.SUBMISSIONS = window.SUBMISSIONS || [];
window.APP_SETTINGS = window.APP_SETTINGS || { vocabMusicUrl: '' };
window.VOCAB_GAMES = window.VOCAB_GAMES || [];
window.VOCAB_LIVE_PEERS = window.VOCAB_LIVE_PEERS || {};
window.TEACHER_NOTIFICATIONS = window.TEACHER_NOTIFICATIONS || [];

function cleanupRealtimeListeners() {
  if (unsubscribeStudentDoc) { try { unsubscribeStudentDoc(); } catch (_) {} unsubscribeStudentDoc = null; }
  if (unsubscribeStudentPortal) { try { unsubscribeStudentPortal(); } catch (_) {} unsubscribeStudentPortal = null; }
  if (unsubscribeTeacherAll) { try { unsubscribeTeacherAll(); } catch (_) {} unsubscribeTeacherAll = null; }
  if (unsubscribeVocabLive) { try { unsubscribeVocabLive(); } catch (_) {} unsubscribeVocabLive = null; }
  if (unsubscribeVocabConfig) { try { unsubscribeVocabConfig(); } catch (_) {} unsubscribeVocabConfig = null; }
  if (unsubscribeBranding) { try { unsubscribeBranding(); } catch (_) {} unsubscribeBranding = null; }
}

function renderTeacherBell() {
  const wrap = document.getElementById('teacherBellWrap');
  if (wrap && window.state.userRole && window.state.userRole !== 'student' && !window.state.previewStudent) {
    wrap.classList.remove('hidden');
  }
  const badge = document.getElementById('teacherBellBadge');
  const listEl = document.getElementById('teacherBellList');
  const items = window.TEACHER_NOTIFICATIONS || [];
  const unread = items.filter(x => !x.read).length;
  if (badge) {
    badge.textContent = unread > 99 ? '99+' : String(unread);
    badge.classList.toggle('hidden', unread === 0);
    badge.style.display = unread > 0 ? 'flex' : 'none';
  }
  if (listEl) {
    if (items.length === 0) {
      listEl.innerHTML = '<div class="p-6 text-center text-xs text-[#86868B]">Chưa có thông báo mới.</div>';
    } else {
      listEl.innerHTML = items.map(n => `
        <div class="px-4 py-3 text-xs ${n.read ? 'bg-white' : 'bg-[#0071E3]/[0.05]'}">
          <div class="flex items-start justify-between gap-2">
            <div class="font-semibold text-[#1D1D1F]">${n.title}</div>
            <span class="text-[10.5px] text-[#86868B] tabular-nums shrink-0">${n.time}</span>
          </div>
          <div class="text-[#6E6E73] mt-0.5">${n.body}${n.score ? ` · <strong class="text-[#0071E3]">${n.score}</strong>` : ''}</div>
        </div>
      `).join('');
    }
  }
}

function pushTeacherNotification(title, body, score) {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  window.TEACHER_NOTIFICATIONS.unshift({
    id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    title,
    body,
    score: score || '',
    time,
    read: false
  });
  if (window.TEACHER_NOTIFICATIONS.length > 50) window.TEACHER_NOTIFICATIONS.length = 50;
  renderTeacherBell();
  window.showToast(`🔔 ${title} ${body}${score ? ' (' + score + ')' : ''}`, 3500);
}

window.toggleTeacherBellDropdown = function (e) {
  if (e) e.stopPropagation();
  const dd = document.getElementById('teacherBellDropdown');
  if (!dd) return;
  const willOpen = dd.classList.contains('hidden');
  dd.classList.toggle('hidden', !willOpen);
  if (willOpen) renderTeacherBell();
};

window.markAllNotificationsRead = function () {
  (window.TEACHER_NOTIFICATIONS || []).forEach(n => { n.read = true; });
  renderTeacherBell();
};

window.clearTeacherNotifications = function () {
  window.TEACHER_NOTIFICATIONS.length = 0;
  renderTeacherBell();
};

if (!window._teacherBellBound) {
  window._teacherBellBound = true;
  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('teacherBellWrap');
    const dd = document.getElementById('teacherBellDropdown');
    if (dd && wrap && !wrap.contains(e.target)) dd.classList.add('hidden');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.getElementById('teacherBellDropdown')?.classList.add('hidden');
  });
}

function stripLeadingTitleLines(lines) {
  const out = [...lines];
  while (out.length > 1) {
    const first = out[0].trim();
    const isHeader = /^(title|topic|tên bài|chủ đề|transcript|audio|listening)\s*[:\-]/i.test(first)
      || (first.length <= 60 && !/[.?!]$/.test(first) && first === first.toUpperCase() && /[A-Z]/.test(first));
    if (isHeader) out.shift();
    else break;
  }
  return out;
}

async function extractDocxText(file) {
  if (!file) return { name: '', contentText: '' };
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.txt')) {
    return { name: file.name, contentText: await file.text() };
  }
  if (lower.endsWith('.docx') && window.mammoth) {
    const buf = await file.arrayBuffer();
    const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return { name: file.name, contentText: (res.value || '').trim() };
  }
  return { name: file.name, contentText: '' };
}

function parseShadowingLines(rawText) {
  if (!rawText || !rawText.trim()) return [];
  const splitRaw = rawText.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  const rawLines = stripLeadingTitleLines(splitRaw);
  const sentences = [];
  rawLines.forEach(line => {
    const cleaned = line.replace(/^\d+[\.)\:]\s*/, '').trim();
    if (!cleaned) return;
    const parts = cleaned.match(/[^.?!]+[.?!]+["']?|[^.?!]+$/g) || [cleaned];
    parts.forEach(p => {
      const s = p.trim();
      if (s) sentences.push(s);
    });
  });
  return sentences.map((en, idx) => ({ id: idx + 1, en, vi: '' }));
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Không đọc được dữ liệu audio.'));
    reader.readAsDataURL(blob);
  });
}

function isSubmissionForExistingItem(sub) {
  if (!sub) return false;
  const aid = sub.assignmentId !== undefined && sub.assignmentId !== null ? String(sub.assignmentId) : '';
  const ttl = String(sub.title || '').trim();
  if (sub.type === 'anagram' || sub.type === 'vocab_race') {
    return (window.VOCAB_GAMES || []).some(g => (aid && String(g.id) === aid) || (ttl && g.title === ttl));
  }
  return (window.ASSIGNMENTS || []).some(a => (aid && String(a.id) === aid) || (ttl && a.title === ttl));
}

function purgeDeletedAssignSubs(assignId, assignTitle) {
  const aid = assignId !== undefined && assignId !== null ? String(assignId) : '';
  const ttl = String(assignTitle || '').trim();
  const matches = (sb) => {
    if (!sb) return false;
    if (aid && String(sb.assignmentId) === aid) return true;
    if (ttl && String(sb.title || '').trim() === ttl) return true;
    return false;
  };
  for (let i = window.SUBMISSIONS.length - 1; i >= 0; i--) {
    if (matches(window.SUBMISSIONS[i])) window.SUBMISSIONS.splice(i, 1);
  }
  (window.STUDENTS || []).forEach(stu => {
    if (Array.isArray(stu.subs)) {
      stu.subs = stu.subs.filter(sb => !matches(sb));
    }
  });
}

function recomputeDerivedStats() {
  const subsByStu = {};
  const subsByEmail = {};
  window.SUBMISSIONS.forEach(sub => {
    if (!isSubmissionForExistingItem(sub)) return;
    const sid = String(sub.studentId || '');
    const em = String(sub.studentEmail || '').trim().toLowerCase();
    if (sid) {
      if (!subsByStu[sid]) subsByStu[sid] = [];
      subsByStu[sid].push(sub);
    }
    if (em) {
      if (!subsByEmail[em]) subsByEmail[em] = [];
      subsByEmail[em].push(sub);
    }
  });

  window.STUDENTS.forEach(stu => {
    if (!stu || typeof stu !== 'object') return;
    const clsAssigns = window.ASSIGNMENTS.filter(a => Array.isArray(a.classIds) && a.classIds.includes(stu.classId));
    const sid = String(stu.id || '');
    const em = String(stu.email || '').trim().toLowerCase();
    const mergedMap = new Map();
    [...(subsByStu[sid] || []), ...(subsByEmail[em] || []), ...(Array.isArray(stu.subs) ? stu.subs : [])].forEach(sb => {
      if (!sb || !isSubmissionForExistingItem(sb)) return;
      const key = String(sb.id || `${sid}_${sb.assignmentId || sb.title || ''}`);
      if (!mergedMap.has(key)) mergedMap.set(key, sb);
    });
    const mySubs = Array.from(mergedMap.values());
    stu.subs = mySubs;
    const doneCount = new Set(mySubs.map(x => String(x.assignmentId || x.title || ''))).size;
    stu.done = `${doneCount}/${clsAssigns.length}`;

    const nums = mySubs.map(x => parseFloat(String(x.score || '').split('/')[0])).filter(n => !Number.isNaN(n));
    stu.avg = nums.length ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1)) : 0;

    if (mySubs.length === 0) stu.tier = 'chualam';
    else if (stu.avg >= 8.5) stu.tier = 'gioi';
    else if (stu.avg >= 6.5) stu.tier = 'kha';
    else stu.tier = 'yeu';

    const hasFlag = mySubs.some(x => x.flag && x.flag.trim());
    stu.flagNote = hasFlag ? 'Nghi làm bừa' : '';
  });

  window.CLASSES.forEach(c => {
    const cStus = window.STUDENTS.filter(s => s.classId === c.id);
    c.students = cStus.length;
    const withSub = cStus.filter(s => (s.subs || []).length > 0);
    c.submitted = cStus.length ? Math.round((withSub.length / cStus.length) * 100) : 0;
    c.unsubmitted = cStus.length - withSub.length;
    c.flagged = cStus.filter(s => !!s.flagNote).length;
    c.avg = withSub.length ? Number((withSub.reduce((a, s) => a + s.avg, 0) / withSub.length).toFixed(1)) : 0;
  });
}

function renderRegisterClassOptions() {
  const sel = document.getElementById('regStuClass');
  if (!sel) return;
  if (window.CLASSES.length > 0) {
    sel.innerHTML = window.CLASSES.map(c => `<option value="${c.id}">Xin vào ${c.name}</option>`).join('');
  }
}

function showLoggedInShell(mode) {
  document.getElementById('authSplash')?.classList.add('hidden');
  document.getElementById('loginView')?.classList.add('hidden');
  document.getElementById('appShell')?.classList.remove('hidden');
  const badge = document.getElementById('headerUserBadge');
  if (badge) badge.textContent = window.state.userName;
  const subRole = document.getElementById('sidebarSubRole');
  const cls = window.CLASSES.find(c => c.id === (window.state.stuClassId || window.state.currentStudent?.classId));
  if (subRole) {
    if (mode === 'pending') {
      subRole.textContent = 'Tài khoản mới · Chờ xếp lớp';
    } else {
      subRole.textContent = window.state.userRole === 'student'
        ? `Học viên · ${cls ? cls.name : 'Chưa xếp lớp'}`
        : (window.state.userRole === 'admin' ? 'Quản trị viên' : 'Giáo viên phụ');
    }
  }

  const btnPrev = document.getElementById('btnPreviewStudent');
  const bellWrap = document.getElementById('teacherBellWrap');
  const teacherEl = document.getElementById('teacherView');
  const studentEl = document.getElementById('studentView');
  const pendingEl = document.getElementById('pendingWaitView');
  const mobileBar = document.getElementById('mobileStudentTabBar');
  const floatContact = document.getElementById('floatingContact');

  if (mode === 'pending') {
    btnPrev?.classList.add('hidden');
    bellWrap?.classList.add('hidden');
    teacherEl?.classList.add('hidden');
    studentEl?.classList.add('hidden');
    mobileBar?.classList.add('hidden');
    floatContact?.classList.remove('hidden');
    pendingEl?.classList.remove('hidden');
    return;
  }

  pendingEl?.classList.add('hidden');
  if (window.state.userRole === 'student') {
    btnPrev?.classList.add('hidden');
    bellWrap?.classList.add('hidden');
    teacherEl?.classList.add('hidden');
    studentEl?.classList.remove('hidden');
    floatContact?.classList.remove('hidden');
    window.renderStudent();
  } else {
    studentEl?.classList.add('hidden');
    floatContact?.classList.add('hidden');
    btnPrev?.classList.remove('hidden');
    bellWrap?.classList.remove('hidden');
    renderTeacherBell();
    teacherEl?.classList.remove('hidden');
    window.renderTeacher();
  }
}

async function resolveUserSession(user) {
  cleanupRealtimeListeners();
  currentAuthUser = user || null;
  if (!user) {
    clearSessionCache();
    window.state.userRole = null;
    window.state.stuClassId = '';
    window.state.currentStudent = null;
    document.getElementById('authBootOverlay')?.classList.add('hidden');
    document.getElementById('authSplash')?.classList.add('hidden');
    document.getElementById('appShell')?.classList.add('hidden');
    document.getElementById('pendingWaitView')?.classList.add('hidden');
    document.getElementById('loginView')?.classList.remove('hidden');
    try {
      const boot = await loadPublicBootstrap();
      if (boot.branding) applyBrandingData(boot.branding);
      if (boot.classes?.length) replaceArr(window.CLASSES, boot.classes);
      renderRegisterClassOptions();
    } catch (_) {}
    return;
  }

  // Ngay khi user tồn tại -> ẩn #authBootOverlay, #loginView và hiện #appShell
  document.getElementById('authBootOverlay')?.classList.add('hidden');
  document.getElementById('authSplash')?.classList.add('hidden');
  document.getElementById('loginView')?.classList.add('hidden');
  document.getElementById('appShell')?.classList.remove('hidden');

  const email = (user.email || '').trim().toLowerCase();
  window.state.userEmail = email;

  try {
    const staff = await getStaffPermission(email);
    if (staff) {
      window.state.userRole = staff.role === 'Admin' ? 'admin' : 'coteacher';
      window.state.userName = staff.name || user.displayName || email;
      window.state.userPhone = staff.phone || '';
      const data = await loadTeacherPortalData();
      replaceArr(window.LEVELS, data.levels);
      replaceArr(window.CLASSES, data.classes);
      replaceArr(window.STAFF_PERMISSIONS, data.staffPermissions || data.staff || []);
      replaceArr(window.PENDING_STUDENTS, data.pendingStudents || data.pending || []);
      replaceArr(window.ASSIGNMENTS, data.assignments);
      replaceArr(window.STUDENTS, data.students);
      replaceArr(window.SUBMISSIONS, data.submissions);
      replaceArr(window.VOCAB_GAMES, data.vocabGames || []);
      if (data.vocabConfig && typeof data.vocabConfig === 'object') {
        window.APP_SETTINGS.vocabMusicUrl = data.vocabConfig.vocabMusicUrl || '';
      }
      if (data.branding && typeof data.branding === 'object') {
        applyBrandingData(data.branding);
      }
      ATTENDANCE_DOCS = data.attendance || [];
      replaceArr(window.ATTENDANCE_LOGS, data.attendance || []);
      if (window.LEVELS.length && !window.LEVELS.some(l => l.id === window.state.selectedLevelId)) {
        window.state.selectedLevelId = window.LEVELS[0].id;
      }
      recomputeDerivedStats();
      _firestoreDataReady = true;
      saveSessionCache();
      showLoggedInShell('teacher');

      unsubscribeBranding = subscribeBrandingConfig((br) => {
        applyBrandingData(br || {});
        saveSessionCache();
        if (window.state.userRole !== 'student' && !window.state.previewStudent && window.state.topTab === 'branding') {
          window.renderTeacher();
        }
      });

      const subSig = (s) => `${s.id}::${s.attemptsCount || 1}::${s.score || ''}::${s.createdAt?.seconds || ''}`;
      let _seenSubIds = new Set(window.SUBMISSIONS.map(subSig));
      let _seenPendingIds = new Set(window.PENDING_STUDENTS.map(x => String(x.id || x.email || '')));
      let _subInit = false;
      let _pendInit = false;

      unsubscribeTeacherAll = subscribeTeacherCollections({
        onClasses: (list) => { replaceArr(window.CLASSES, list); recomputeDerivedStats(); saveSessionCache(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onStudents: (list) => { replaceArr(window.STUDENTS, list); recomputeDerivedStats(); saveSessionCache(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onPending: (list) => {
          if (_pendInit) {
            const added = (list || []).filter(p => !_seenPendingIds.has(String(p.id || p.email || '')));
            if (added.length > 0 && window.state.userRole !== 'student' && !window.state.previewStudent) {
              added.forEach(p => pushTeacherNotification(p.name || 'Học viên mới', 'vừa đăng ký chờ duyệt vào lớp', ''));
            }
          }
          _pendInit = true;
          _seenPendingIds = new Set((list || []).map(x => String(x.id || x.email || '')));
          replaceArr(window.PENDING_STUDENTS, list);
          saveSessionCache();
          if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher();
        },
        onAssignments: (list) => { replaceArr(window.ASSIGNMENTS, list); recomputeDerivedStats(); saveSessionCache(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onSubmissions: (list) => {
          if (_subInit) {
            const added = (list || []).filter(s => !_seenSubIds.has(subSig(s)));
            if (added.length > 0 && window.state.userRole !== 'student' && !window.state.previewStudent) {
              added.forEach(s => pushTeacherNotification(s.studentName || 'Học viên', `vừa nộp bài ${s.title || ''}`, s.score || ''));
            }
          }
          _subInit = true;
          _seenSubIds = new Set((list || []).map(subSig));
          replaceArr(window.SUBMISSIONS, list);
          recomputeDerivedStats();
          saveSessionCache();
          if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher();
        },
        onStaff: (list) => { replaceArr(window.STAFF_PERMISSIONS, list); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onVocabGames: (list) => { replaceArr(window.VOCAB_GAMES, list); saveSessionCache(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onVocabConfig: (cfg) => { window.APP_SETTINGS.vocabMusicUrl = (cfg && cfg.vocabMusicUrl) || ''; saveSessionCache(); },
        onAttendance: (list) => { ATTENDANCE_DOCS = list || []; replaceArr(window.ATTENDANCE_LOGS, list || []); saveSessionCache(); if (window.state.userRole !== 'student' && !window.state.previewStudent && window.state.classSection === 'attendance') window.renderTeacher(); }
      });
      return;
    }

    const stu = await getStudentByEmail(email);
    if (stu) {
      window.state.userRole = 'student';
      window.state.userName = stu.name || user.displayName || email;
      window.state.stuClassId = stu.classId || '';
      window.state.currentStudent = stu;
      const sData = await loadStudentPortalData(stu);
      if (sData.classes?.length) replaceArr(window.CLASSES, sData.classes);
      else if (sData.cls && !window.CLASSES.some(c => c.id === sData.cls.id)) window.CLASSES.push(sData.cls);
      replaceArr(window.ASSIGNMENTS, sData.assignments);
      replaceArr(window.STUDENTS, (sData.classmates || []).filter(x => x && typeof x === 'object'));
      replaceArr(window.SUBMISSIONS, sData.submissions);
      replaceArr(window.VOCAB_GAMES, sData.vocabGames || []);
      if (sData.vocabConfig && typeof sData.vocabConfig === 'object') {
        window.APP_SETTINGS.vocabMusicUrl = sData.vocabConfig.vocabMusicUrl || '';
      }
      recomputeDerivedStats();
      const me = window.STUDENTS.find(x => String(x.id) === String(stu.id));
      if (me) window.state.currentStudent = me;
      _firestoreDataReady = true;
      saveSessionCache();

      unsubscribeVocabConfig = subscribeVocabConfig((cfg) => {
        window.APP_SETTINGS.vocabMusicUrl = (cfg && cfg.vocabMusicUrl) || '';
      });

      unsubscribeBranding = subscribeBrandingConfig((br) => {
        applyBrandingData(br || {});
        saveSessionCache();
        if (window.state.stuPageMode === 'home') window.renderStudent();
      });

      unsubscribeStudentPortal = subscribeStudentPortalCollections({
        classId: stu.classId,
        studentEmail: email,
        onAssignments: (list) => {
          replaceArr(window.ASSIGNMENTS, list);
          recomputeDerivedStats();
          saveSessionCache();
          if (window.state.stuPageMode === 'home') window.renderStudent();
        },
        onVocabGames: (list) => {
          replaceArr(window.VOCAB_GAMES, list);
          saveSessionCache();
          if (window.state.stuPageMode === 'home') window.renderStudent();
        },
        onSubmissions: (list) => {
          replaceArr(window.SUBMISSIONS, list);
          recomputeDerivedStats();
          const curM = window.STUDENTS.find(x => String(x.id) === String(stu.id));
          if (curM) window.state.currentStudent = curM;
          saveSessionCache();
          if (window.state.stuPageMode === 'home') window.renderStudent();
        },
        onStudentDoc: (freshDoc) => {
          if (!freshDoc) return;
          const idx = window.STUDENTS.findIndex(x => String(x.id) === String(freshDoc.id));
          if (idx >= 0) window.STUDENTS[idx] = { ...window.STUDENTS[idx], ...freshDoc };
          else window.STUDENTS.push(freshDoc);
          recomputeDerivedStats();
          const curM = window.STUDENTS.find(x => String(x.id) === String(freshDoc.id));
          if (curM) window.state.currentStudent = curM;
          saveSessionCache();
          if (window.state.stuPageMode === 'home') window.renderStudent();
        }
      });

      // Khôi phục trạng thái bài Speaking Q&A đã nộp từ Firestore
      window.SUBMISSIONS.filter(sb => String(sb.studentId) === String(stu.id) && sb.type === 'speaking_qa').forEach(sb => {
        if (!window.state.speakingSubmitted) window.state.speakingSubmitted = {};
        if (!window.state.speakingGrades) window.state.speakingGrades = {};
        if (!window.state.dictQaTexts) window.state.dictQaTexts = {};
        window.state.speakingSubmitted[sb.assignmentId] = true;
        if (sb.grades) window.state.speakingGrades[sb.assignmentId] = sb.grades;
        if (sb.dictationText) window.state.dictQaTexts[sb.assignmentId] = sb.dictationText;
      });

      showLoggedInShell('student');

      unsubscribeStudentDoc = subscribeToStudentDoc(email, async (freshStu) => {
        if (!freshStu) return;
        const classChanged = freshStu.classId !== window.state.currentStudent?.classId;
        window.state.currentStudent = { ...(window.state.currentStudent || {}), ...freshStu };
        window.state.stuClassId = freshStu.classId || '';
        window.state.userName = freshStu.name || window.state.userName;
        if (classChanged) {
          const nextData = await loadStudentPortalData(freshStu);
          if (nextData.classes?.length) replaceArr(window.CLASSES, nextData.classes);
          else if (nextData.cls && !window.CLASSES.some(c => c.id === nextData.cls.id)) window.CLASSES.push(nextData.cls);
          replaceArr(window.ASSIGNMENTS, nextData.assignments);
          replaceArr(window.STUDENTS, (nextData.classmates || []).filter(x => x && typeof x === 'object'));
          replaceArr(window.SUBMISSIONS, nextData.submissions);
          recomputeDerivedStats();
          window.renderStudent();
        }
      });
      return;
    }

    // Học viên mới tinh chưa có trong cả staff_permissions lẫn students -> chỉ hiện #pendingWaitView
    window.state.userRole = 'student';
    window.state.stuClassId = '';
    window.state.userName = user.displayName || email;
    window.state.currentStudent = null;
    const classesList = await loadClassesList();
    replaceArr(window.CLASSES, classesList);
    replaceArr(window.ASSIGNMENTS, []);
    replaceArr(window.STUDENTS, []);
    showLoggedInShell('pending');

    const pwEmail = document.getElementById('pendingWaitEmail');
    if (pwEmail) pwEmail.textContent = email;
    const joinSel = document.getElementById('joinClassSelect');
    if (joinSel) {
      joinSel.innerHTML = classesList.length
        ? classesList.map(c => `<option value="${c.id}">${c.name}</option>`).join('')
        : '<option value="">Chưa có lớp học</option>';
    }
    const joinNameEl = document.getElementById('joinName');
    if (joinNameEl && !joinNameEl.value.trim()) {
      joinNameEl.value = user.displayName || '';
    }

    const pending = await getPendingByEmail(email);
    if (pending) {
      const badgeEl = document.getElementById('pendingStatusBadge');
      if (badgeEl) badgeEl.textContent = 'Đang chờ Admin duyệt';
      if (joinNameEl && pending.name) joinNameEl.value = pending.name;
      const joinPhoneEl = document.getElementById('joinPhone');
      if (joinPhoneEl && pending.phone) joinPhoneEl.value = pending.phone;
      if (joinSel && pending.targetClass) joinSel.value = pending.targetClass;
      document.getElementById('joinSentNotice')?.classList.remove('hidden');
    }

    // Tự động chuyển vào lớp ngay khi Admin bấm Duyệt
    unsubscribeStudentDoc = subscribeToStudentDoc(email, async (approvedStu) => {
      if (approvedStu && approvedStu.classId) {
        await resolveUserSession(user);
      }
    });
  } catch (err) {
    console.error('resolveUserSession error:', err);
    window.showToast('Lỗi tải dữ liệu Firebase: ' + (err.message || err.code || err));
  }
}

checkRedirectResult().catch((err) => {
  console.error('getRedirectResult error:', err);
  const errEl = document.getElementById('loginError');
  if (errEl && err?.message) {
    errEl.textContent = 'Đăng nhập Google thất bại: ' + (err.message || err.code);
    errEl.classList.remove('hidden');
  }
});

if (!restoreSessionFromCache()) {
  document.getElementById('authBootOverlay')?.classList.remove('hidden');
  document.getElementById('loginView')?.classList.add('hidden');
}

onAuthChange(resolveUserSession);

window.handleGoogleLogin = async function () {
  const err = document.getElementById('loginError');
  if (err) err.classList.add('hidden');
  try {
    await loginWithGoogle();
  } catch (e) {
    if (e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request')) {
      return;
    }
    if (err) {
      err.textContent = 'Đăng nhập Google thất bại: ' + (e.message || e.code);
      err.classList.remove('hidden');
    }
  }
};

window.handleLogin = async function () {
  const email = (document.getElementById('loginEmail')?.value || '').trim().toLowerCase();
  const pwd = document.getElementById('loginPassword')?.value || '';
  const err = document.getElementById('loginError');
  if (err) { err.textContent = ''; err.classList.add('hidden'); }
  if (!email || !pwd.trim()) {
    if (err) { err.textContent = 'Vui lòng nhập đầy đủ Gmail và mật khẩu.'; err.classList.remove('hidden'); }
    return;
  }
  try {
    await loginWithEmail(email, pwd);
  } catch (e) {
    console.error('handleLogin error:', e);
    if (err) {
      if (e && (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' || e.code === 'auth/user-not-found')) {
        err.textContent = 'Gmail hoặc mật khẩu chưa đúng. Nếu trước đây bạn dùng Google, hãy bấm Đăng nhập bằng Google hoặc vào Quên mật khẩu để tạo mật khẩu.';
      } else {
        const code = e?.code ? `${e.code}: ` : '';
        err.textContent = `${code}${e?.message || 'Đăng nhập thất bại.'}`;
      }
      err.classList.remove('hidden');
    }
  }
};

window.toggleStudentPreview = function () {
  window.state.previewStudent = !window.state.previewStudent;
  const btn = document.getElementById('btnPreviewStudent');
  if (btn) btn.classList.remove('hidden');
  if (window.state.previewStudent) {
    if (btn) btn.textContent = 'Quay lại Quản lý';
    document.getElementById('teacherView')?.classList.add('hidden');
    document.getElementById('studentView')?.classList.remove('hidden');
    window.state.stuPageMode = 'home';
    window.state.stuTab = 'tasks';
    window.renderStudent();
  } else {
    if (btn) btn.textContent = 'Xem giao diện Học viên';
    document.getElementById('studentView')?.classList.add('hidden');
    document.getElementById('teacherView')?.classList.remove('hidden');
    window.renderTeacher();
  }
};

window.handleForgotPassword = async function () {
  const email = (document.getElementById('loginEmail')?.value || '').trim().toLowerCase();
  const err = document.getElementById('loginError');
  if (err) err.classList.add('hidden');
  if (!email) {
    const msg = 'Vui lòng nhập Gmail của bạn vào ô trên trước rồi bấm Quên mật khẩu!';
    if (err) { err.textContent = msg; err.classList.remove('hidden'); }
    window.showToast(msg);
    return;
  }
  try {
    await sendResetPassword(email);
    window.showToast('Đã gửi link đặt lại mật khẩu tới ' + email);
  } catch (e) {
    const msg = 'Lỗi gửi email đặt lại mật khẩu: ' + (e.message || e.code);
    if (err) { err.textContent = msg; err.classList.remove('hidden'); }
    window.showToast(msg);
  }
};

window.handleStudentRegister = async function () {
  const n = document.getElementById('regStuName')?.value.trim();
  const e = document.getElementById('regStuEmail')?.value.trim().toLowerCase();
  const pw = document.getElementById('regStuPass')?.value || '';
  const pw2 = document.getElementById('regStuPass2')?.value || '';
  const clsId = document.getElementById('regStuClass')?.value || window.CLASSES[0]?.id || 'A1';
  const errBox = document.getElementById('regErrorBox');
  if (errBox) errBox.classList.add('hidden');
  if (!n || !e || !pw) {
    if (errBox) { errBox.textContent = 'Điền đủ Họ tên, Gmail và Mật khẩu!'; errBox.classList.remove('hidden'); }
    return;
  }
  if (pw.length < 6) {
    if (errBox) { errBox.textContent = 'Mật khẩu phải có ít nhất 6 ký tự!'; errBox.classList.remove('hidden'); }
    return;
  }
  if (pw !== pw2) {
    if (errBox) { errBox.textContent = 'Mật khẩu nhập lại không khớp!'; errBox.classList.remove('hidden'); }
    return;
  }
  try {
    await registerStudentAccount(e, pw, n);
    await addPendingStudent({ name: n, email: e, phone: '', targetClass: clsId });
    window.showToast('Đã tạo tài khoản cho ' + n + ' và gửi yêu cầu chờ duyệt!');
  } catch (err) {
    if (errBox) {
      errBox.textContent = 'Lỗi tạo tài khoản: ' + (err.message || err.code);
      errBox.classList.remove('hidden');
    }
  }
};

window.submitJoinClassRequest = async function () {
  const n = (document.getElementById('joinName')?.value || window.state.userName || '').trim();
  const p = (document.getElementById('joinPhone')?.value || '').trim();
  const clsId = document.getElementById('joinClassSelect')?.value || window.CLASSES[0]?.id || 'A1';
  if (!n || !p) { window.showToast('Vui lòng nhập Họ tên và SĐT/Zalo!'); return; }
  try {
    await addPendingStudent({ name: n, email: window.state.userEmail, phone: p, targetClass: clsId });
    const badgeEl = document.getElementById('pendingStatusBadge');
    if (badgeEl) badgeEl.textContent = 'Đang chờ Admin duyệt';
    document.getElementById('joinSentNotice')?.classList.remove('hidden');
    window.showToast('Đã gửi yêu cầu vào lớp!');
  } catch (err) {
    window.showToast('Lỗi gửi yêu cầu: ' + (err.message || err.code));
  }
};

window.logout = async function () {
  _firestoreDataReady = false;
  clearSessionCache();
  cleanupRealtimeListeners();
  try { await logoutUser(); } catch (_) {}
};

window.saveProfile = async function () {
  const n = (document.getElementById('profName')?.value || '').trim();
  const p = (document.getElementById('profPhone')?.value || '').trim();
  const newPass = (document.getElementById('profNewPass')?.value || '').trim();
  if (!n) { window.showToast('Tên không được để trống!'); return; }
  if (newPass && newPass.length < 6) {
    window.showToast('Mật khẩu mới phải có ít nhất 6 ký tự!');
    return;
  }
  const isStaff = window.state.userRole === 'admin' || window.state.userRole === 'coteacher';
  try {
    await updateCurrentUserProfile(n, p, isStaff, window.state.userEmail);
    if (newPass.length >= 6) {
      await setOrUpdatePassword(newPass);
    }
    window.state.userName = n;
    window.state.userPhone = p;
    if (window.state.currentStudent) {
      window.state.currentStudent.name = n;
      window.state.currentStudent.phone = p;
    }
    const badge = document.getElementById('headerUserBadge');
    if (badge) badge.textContent = n;
    window.closeModal();
    window.showToast(newPass.length >= 6 ? 'Đã cập nhật hồ sơ & mật khẩu mới!' : 'Đã cập nhật thông tin cá nhân!');
  } catch (err) {
    window.showToast('Lỗi cập nhật hồ sơ: ' + (err.message || err.code));
  }
};

window.onPushFilePick = async function (inputEl, badgeId, titleInputId) {
  const f = inputEl?.files && inputEl.files[0];
  const badge = document.getElementById(badgeId);
  if (!f) return;
  if (badge) {
    const kb = Math.max(1, Math.round(f.size / 1024));
    badge.innerHTML = `<span class="text-[#0071E3] font-semibold">✓ ${f.name}</span> <span class="text-[#86868B]">(${kb} KB)</span>`;
  }
  const tIn = titleInputId ? document.getElementById(titleInputId) : null;
  if (tIn && !tIn.value.trim()) {
    tIn.value = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  }
  if (inputEl.id === 'pushDictQaDocx' || inputEl.id === 'pushDictQaQsDocx') {
    try {
      const parsed = await extractDocxText(f);
      const targetId = inputEl.id === 'pushDictQaDocx' ? 'pushDictQaPaste' : 'pushDictQaQuestions';
      const targetEl = document.getElementById(targetId);
      if (targetEl && parsed.contentText) {
        targetEl.value = parsed.contentText;
        window.showToast(`Đã đọc nội dung từ ${f.name}`);
      } else if (targetEl && !parsed.contentText) {
        window.showToast(`Không trích xuất được chữ từ ${f.name}`);
      }
    } catch (err) {
      window.showToast('Lỗi đọc file Word: ' + (err.message || err));
    }
  }
};

function splitDictQaDocxText(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return { transcriptText: '', speakingQuestions: [] };

  const qMarkerRx = /^\s*(?:\[(?:CAU\s*HOI|CÂU\s*HỎI|QUESTIONS?)\]|(?:CÂU\s*HỎI|CAU\s*HOI|QUESTIONS?)\s*:)\s*/im;
  const subHeaderRx = /^\s*(?:\[SUB\]|SUB:|TRANSCRIPT:|BÀI NGHE:|NOI DUNG:|NỘI DUNG:)\s*/i;

  const match = text.match(qMarkerRx);
  if (!match) {
    return {
      transcriptText: text.replace(subHeaderRx, '').trim(),
      speakingQuestions: []
    };
  }

  const splitIdx = match.index;
  const subPart = text.slice(0, splitIdx).replace(subHeaderRx, '').trim();
  const qPart = text.slice(splitIdx + match[0].length).trim();
  const speakingQuestions = qPart
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);

  return { transcriptText: subPart, speakingQuestions };
}

window.submitBulkPushTable = async function () {
  const bpType = window.state.bulkPushType || 'Trắc nghiệm';
  const rows = (window.state.bulkRows || []).filter(r =>
    r.title || r.wordFileName || r.audioFileName || r._wordFileObj || r._audioFileObj || (r.vgWords && r.vgWords.length >= 4)
  );
  if (rows.length === 0) {
    window.showToast('Hãy nhập ít nhất 1 hàng có tên bài hoặc file!');
    return;
  }

  window.showToast('Đang xử lý & lưu bài giao lên hệ thống...');
  try {
    let count = 0;
    const baseTs = Date.now();

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const ids = r.classIds && r.classIds.length ? r.classIds : (window.CLASSES[0] ? [window.CLASSES[0].id] : []);
      const normOpenAt = r.openAt ? (/^\d{4}-\d{2}-\d{2}$/.test(r.openAt) ? `${r.openAt}T00:00` : r.openAt) : '';
      const normCloseAt = r.closeAt ? (/^\d{4}-\d{2}-\d{2}$/.test(r.closeAt) ? `${r.closeAt}T23:59` : r.closeAt) : '';

      if (bpType === 'Đấu trường Từ vựng') {
        if (!r.vgWords || r.vgWords.length < 4) continue;
        for (let cIdx = 0; cIdx < ids.length; cIdx++) {
          const cid = ids[cIdx];
          const vgObj = {
            id: `vg_${baseTs}_${idx}_${cIdx}`,
            classId: cid,
            title: r.title || 'Bộ từ mới',
            direction: r.vgDir || 'en_vi',
            mode: r.vgMode || 'live',
            resetWrong: Number(r.vgReset || 0),
            timeLimitType: r.vgTimeType || 'none',
            timeLimitVal: Number(r.vgTimeVal || 10),
            openAt: normOpenAt,
            closeAt: normCloseAt,
            musicUrl: window.APP_SETTINGS?.vocabMusicUrl || '',
            status: 'open',
            words: r.vgWords
          };
          await saveVocabGame(vgObj);
          if (!window.VOCAB_GAMES.some(x => x.id === vgObj.id)) window.VOCAB_GAMES.unshift(vgObj);
          count++;
        }
      } else {
        let contentText = '';
        let questions = [];
        let lines = [];
        let transcriptText = '';
        let speakingQuestions = [];

        if (r._wordFileObj) {
          const parsed = await extractDocxText(r._wordFileObj);
          contentText = parsed.contentText || '';
          if (bpType === 'Trắc nghiệm' && contentText && typeof window.parseWordWorksheet === 'function') {
            questions = window.parseWordWorksheet(contentText);
          } else if (bpType === 'Nghe & Shadowing' && contentText) {
            lines = parseShadowingLines(contentText);
          } else if (bpType === 'Nghe chép & Trả lời' && contentText) {
            const splitRes = splitDictQaDocxText(contentText);
            transcriptText = splitRes.transcriptText;
            speakingQuestions = splitRes.speakingQuestions;
          }
        }

        if (r._qsFileObj && speakingQuestions.length === 0) {
          const qsParsed = await extractDocxText(r._qsFileObj);
          speakingQuestions = (qsParsed.contentText || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        }

        let audioUrl = '';
        if (r._audioFileObj) {
          window.showToast(`Đang tải audio (${r._audioFileObj.name}) lên Cloudinary...`);
          audioUrl = await uploadAudioToCloudinary(r._audioFileObj, r._audioFileObj.name);
        }

        const dueLbl = normCloseAt
          ? (typeof window.formatScheduleShort === 'function' ? window.formatScheduleShort(normCloseAt) : normCloseAt)
          : 'Không giới hạn';
        const attemptsNum = (r.attempts === 0 || r.attempts === '0') ? 0 : (Number(r.attempts) || 3);
        const autoWeek = (normOpenAt && typeof window.getWeekFromDate === 'function') ? window.getWeekFromDate(normOpenAt) : '';
        const resolvedWeek = autoWeek || r.week || window.WEEKS_LIST[0] || '';

        const newAssign = {
          id: String(baseTs + idx),
          week: resolvedWeek,
          session: r.session || 'Buổi 1',
          sessionName: r.session || 'Buổi 1',
          classIds: ids,
          type: bpType,
          title: r.title || 'Bài tập mới',
          wordFile: r.wordFileName || (r._wordFileObj ? r._wordFileObj.name : ''),
          contentText,
          questions,
          lines,
          audioFile: audioUrl || r.audioFileName || '',
          audioDataUrl: audioUrl,
          audioUrl,
          transcriptText,
          speakingQuestions,
          qaCount: speakingQuestions.length || 3,
          openAt: normOpenAt,
          closeAt: normCloseAt,
          attempts: attemptsNum,
          maxAttempts: attemptsNum,
          timeLimit: Number(r.timeLimit || 0),
          due: dueLbl,
          done: '0 HS',
          open: true
        };

        await createAssignment(newAssign);
        if (!window.ASSIGNMENTS.some(a => String(a.id) === newAssign.id)) {
          window.ASSIGNMENTS.unshift(newAssign);
        }
        count++;
      }
    }

    window.state.bulkRows = [];
    window.state.page = window.state.bulkReturnPage || 'overview';
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast(`Đã giao thành công ${count} mục!`);
  } catch (err) {
    console.error('submitBulkPushTable error:', err);
    window.showToast('Lỗi giao bài: ' + (err.message || err.code || err));
  }
};

window.saveLibraryTable = async function (actionMode) {
  const isPublish = actionMode === 'publish';
  const draftRows = (window.state.libDraftRows || []).filter(r =>
    r.title || r.wordFileName || r.audioFileName || r._wordFileObj || r._audioFileObj || (r.vgWords && r.vgWords.length >= 4) || (r.words && r.words.length >= 4)
  );
  const editEntries = Object.entries(window.state.libEdits || {});

  if (draftRows.length === 0 && editEntries.length === 0) {
    if (isPublish) {
      const draftExisting = [
        ...window.ASSIGNMENTS.filter(a => a.published === false).map(a => ({ _isVg: false, _rawId: String(a.id) })),
        ...window.VOCAB_GAMES.filter(g => g.published === false).map(g => ({ _isVg: true, _rawId: String(g.id) }))
      ];
      if (draftExisting.length === 0) {
        window.showToast('Không có thay đổi hoặc bản nháp nào cần lưu!');
        return;
      }
      if (!confirm(`Xác nhận Lưu & Giao ${draftExisting.length} bài nháp cho học viên?`)) return;
      try {
        window.showToast('Đang xuất bản các bài nháp...');
        for (const item of draftExisting) {
          if (item._isVg) {
            const g = window.VOCAB_GAMES.find(x => String(x.id) === item._rawId);
            if (g) { g.published = true; await saveVocabGame({ ...g, published: true }); }
          } else {
            const a = window.ASSIGNMENTS.find(x => String(x.id) === item._rawId);
            if (a) { a.published = true; await updateAssignment(a.id, { published: true }); }
          }
        }
        recomputeDerivedStats();
        window.renderTeacher();
        window.showToast(`Đã giao ${draftExisting.length} bài cho học viên!`);
      } catch (err) {
        window.showToast('Lỗi xuất bản: ' + (err.message || err));
      }
      return;
    }
    window.showToast('Chưa có thay đổi nào để lưu!');
    return;
  }

  if (isPublish && !confirm(`Xác nhận Lưu & Giao (${draftRows.length} bài mới, ${editEntries.length} bài đã sửa) cho học viên?`)) {
    return;
  }

  window.showToast(isPublish ? 'Đang lưu & giao bài lên Firebase...' : 'Đang lưu nháp lên Firebase...');
  try {
    const baseTs = Date.now();
    let savedCount = 0;

    for (let i = 0; i < draftRows.length; i++) {
      const r = draftRows[i];
      const tp = r.type || window.state.libTab || 'Trắc nghiệm';
      const ids = r.classIds && r.classIds.length ? r.classIds : (window.CLASSES[0] ? [window.CLASSES[0].id] : []);
      const normOpenAt = r.openAt ? (/^\d{4}-\d{2}-\d{2}$/.test(r.openAt) ? `${r.openAt}T00:00` : r.openAt) : '';
      const normCloseAt = r.closeAt ? (/^\d{4}-\d{2}-\d{2}$/.test(r.closeAt) ? `${r.closeAt}T23:59` : r.closeAt) : '';

      if (tp === 'Đấu trường Từ vựng') {
        const words = r.words || r.vgWords || [];
        if (words.length < 4) continue;
        for (let cIdx = 0; cIdx < ids.length; cIdx++) {
          const vgObj = {
            id: `vg_${baseTs}_${i}_${cIdx}`,
            classId: ids[cIdx],
            title: r.title || 'Bộ từ mới',
            gameType: r.gameType || 'both',
            direction: r.direction || r.vgDir || 'en_vi',
            mode: r.mode || r.vgMode || 'live',
            resetWrong: Number(r.resetWrong ?? r.vgReset ?? 1),
            timeLimitType: r.timeLimitType || r.vgTimeType || 'none',
            timeLimitVal: Number(r.timeLimitVal ?? r.vgTimeVal ?? 10),
            openAt: normOpenAt,
            closeAt: normCloseAt,
            musicUrl: window.APP_SETTINGS?.vocabMusicUrl || '',
            status: 'open',
            published: isPublish,
            words
          };
          await saveVocabGame(vgObj);
          if (!window.VOCAB_GAMES.some(x => x.id === vgObj.id)) window.VOCAB_GAMES.unshift(vgObj);
          savedCount++;
        }
      } else {
        let contentText = '';
        let questions = [];
        let lines = [];
        let transcriptText = '';
        let speakingQuestions = [];

        if (r._wordFileObj) {
          const parsed = await extractDocxText(r._wordFileObj);
          contentText = parsed.contentText || '';
          if (tp === 'Trắc nghiệm' && contentText && typeof window.parseWordWorksheet === 'function') {
            questions = window.parseWordWorksheet(contentText);
          } else if (tp === 'Nghe & Shadowing' && contentText) {
            lines = parseShadowingLines(contentText);
          } else if (tp === 'Nghe chép & Trả lời' && contentText) {
            const sp = splitDictQaDocxText(contentText);
            transcriptText = sp.transcriptText;
            speakingQuestions = sp.speakingQuestions;
          }
        }

        let audioUrl = '';
        if (r._audioFileObj) {
          audioUrl = await uploadAudioToCloudinary(r._audioFileObj, r._audioFileObj.name);
        }

        const attemptsNum = (r.attempts === 0 || r.attempts === '0') ? 0 : (Number(r.attempts) || 3);
        const autoWeek = (normOpenAt && typeof window.getWeekFromDate === 'function') ? window.getWeekFromDate(normOpenAt) : '';
        const resolvedWeek = autoWeek || r.week || window.WEEKS_LIST[0] || '';
        const dueLbl = normCloseAt ? (typeof window.formatScheduleShort === 'function' ? window.formatScheduleShort(normCloseAt) : normCloseAt) : 'Không giới hạn';

        const newAssign = {
          id: String(baseTs + i),
          week: resolvedWeek,
          session: r.session || 'Buổi 1',
          sessionName: r.session || 'Buổi 1',
          classIds: ids,
          type: tp,
          title: r.title || 'Bài tập mới',
          wordFile: r.wordFileName || (r._wordFileObj ? r._wordFileObj.name : ''),
          contentText,
          questions,
          lines,
          audioFile: audioUrl || r.audioFileName || '',
          audioDataUrl: audioUrl,
          audioUrl,
          transcriptText,
          speakingQuestions,
          qaCount: speakingQuestions.length || 3,
          openAt: normOpenAt,
          closeAt: normCloseAt,
          attempts: attemptsNum,
          maxAttempts: attemptsNum,
          timeLimit: Number(r.timeLimit || 0),
          duration: Number(r.timeLimit || 0),
          due: dueLbl,
          done: '0 HS',
          open: true,
          published: isPublish
        };
        await createAssignment(newAssign);
        if (!window.ASSIGNMENTS.some(a => String(a.id) === newAssign.id)) window.ASSIGNMENTS.unshift(newAssign);
        savedCount++;
      }
    }

    for (const [rawId, ed] of editEntries) {
      const normOpenAt = ed.openAt !== undefined ? (ed.openAt ? (/^\d{4}-\d{2}-\d{2}$/.test(ed.openAt) ? `${ed.openAt}T00:00` : ed.openAt) : '') : undefined;
      const normCloseAt = ed.closeAt !== undefined ? (ed.closeAt ? (/^\d{4}-\d{2}-\d{2}$/.test(ed.closeAt) ? `${ed.closeAt}T23:59` : ed.closeAt) : '') : undefined;

      if (ed._isVg) {
        const g = window.VOCAB_GAMES.find(x => String(x.id) === String(rawId));
        if (!g) continue;
        const patch = {
          title: ed.title !== undefined ? ed.title : g.title,
          gameType: ed.gameType || g.gameType || 'both',
          direction: ed.direction || ed.vgDir || g.direction,
          mode: ed.mode || ed.vgMode || g.mode,
          resetWrong: ed.resetWrong !== undefined ? Number(ed.resetWrong) : g.resetWrong,
          timeLimitType: ed.timeLimitType || ed.vgTimeType || g.timeLimitType,
          timeLimitVal: ed.timeLimitVal !== undefined ? Number(ed.timeLimitVal) : (ed.vgTimeVal !== undefined ? Number(ed.vgTimeVal) : (g.timeLimitVal ?? 10)),
          openAt: normOpenAt !== undefined ? normOpenAt : (g.openAt || ''),
          closeAt: normCloseAt !== undefined ? normCloseAt : (g.closeAt || ''),
          words: ed.words || ed.vgWords || g.words || [],
          classId: Array.isArray(ed.classIds) && ed.classIds.length ? ed.classIds[0] : g.classId,
          published: isPublish ? true : (g.published ?? false)
        };
        await saveVocabGame({ ...g, ...patch });
        Object.assign(g, patch);
        savedCount++;
      } else {
        const a = window.ASSIGNMENTS.find(x => String(x.id) === String(rawId));
        if (!a) continue;
        const patch = {};
        if (ed.title !== undefined) patch.title = ed.title;
        if (normOpenAt !== undefined) {
          patch.openAt = normOpenAt;
          if (normOpenAt && typeof window.getWeekFromDate === 'function') patch.week = window.getWeekFromDate(normOpenAt);
        }
        if (normCloseAt !== undefined) {
          patch.closeAt = normCloseAt;
          patch.due = normCloseAt ? (typeof window.formatScheduleShort === 'function' ? window.formatScheduleShort(normCloseAt) : normCloseAt) : 'Không giới hạn';
        }
        if (ed.attempts !== undefined) {
          const att = (ed.attempts === 0 || ed.attempts === '0') ? 0 : Number(ed.attempts);
          patch.attempts = att;
          patch.maxAttempts = att;
        }
        if (ed.timeLimit !== undefined) {
          patch.timeLimit = Number(ed.timeLimit) || 0;
          patch.duration = patch.timeLimit;
        }
        if (Array.isArray(ed.classIds)) patch.classIds = ed.classIds;
        if (ed._wordFileObj) {
          const parsed = await extractDocxText(ed._wordFileObj);
          patch.wordFile = parsed.name;
          patch.contentText = parsed.contentText || '';
          const tp = a.type || 'Trắc nghiệm';
          if (tp === 'Trắc nghiệm' && patch.contentText && typeof window.parseWordWorksheet === 'function') {
            patch.questions = window.parseWordWorksheet(patch.contentText);
          } else if (tp === 'Nghe & Shadowing' && patch.contentText) {
            patch.lines = parseShadowingLines(patch.contentText);
          } else if ((tp === 'Nghe chép & Trả lời' || tp === 'dictation_qa') && patch.contentText) {
            const sp = splitDictQaDocxText(patch.contentText);
            patch.transcriptText = sp.transcriptText;
            patch.speakingQuestions = sp.speakingQuestions;
            patch.qaCount = sp.speakingQuestions.length || 3;
          }
        }
        if (ed._audioFileObj) {
          const audioUrl = await uploadAudioToCloudinary(ed._audioFileObj, ed._audioFileObj.name);
          patch.audioFile = audioUrl;
          patch.audioDataUrl = audioUrl;
          patch.audioUrl = audioUrl;
        }
        if (isPublish) patch.published = true;
        await updateAssignment(a.id, patch);
        Object.assign(a, patch);
        savedCount++;
      }
    }

    const savedDraftIds = new Set(draftRows.map(r => r.id));
    window.state.libDraftRows = (window.state.libDraftRows || []).filter(r => !savedDraftIds.has(r.id));
    window.state.libEdits = {};
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast(isPublish ? `Đã Lưu & Giao ${savedCount} bài thành công!` : `Đã lưu nháp ${savedCount} bài!`);
  } catch (err) {
    console.error('saveLibraryTable error:', err);
    window.showToast('Lỗi lưu bảng: ' + (err.message || err.code || err));
  }
};

window.deleteSingleLibraryRow = async function (rk, isNew, isVg) {
  if (!confirm('Xóa bài tập này?')) return;
  try {
    if (isNew) {
      window.state.libDraftRows = (window.state.libDraftRows || []).filter(r => r.id !== rk);
    } else {
      const rawId = rk.replace(/^(vg_|as_)/, '');
      if (isVg) {
        await deleteVocabGameDoc(rawId);
        const idx = window.VOCAB_GAMES.findIndex(g => String(g.id) === rawId);
        if (idx >= 0) window.VOCAB_GAMES.splice(idx, 1);
      } else {
        const idx = window.ASSIGNMENTS.findIndex(a => String(a.id) === rawId);
        const oldTitle = idx >= 0 ? window.ASSIGNMENTS[idx].title : '';
        await deleteAssignmentDoc(rawId);
        await deleteSubmissionsByAssignment(rawId);
        if (idx >= 0) window.ASSIGNMENTS.splice(idx, 1);
        purgeDeletedAssignSubs(rawId, oldTitle);
      }
      if (window.state.libEdits) delete window.state.libEdits[rawId];
    }
    if (window.state.libSelectedIds) delete window.state.libSelectedIds[rk];
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã xóa!');
  } catch (err) {
    window.showToast('Lỗi xóa: ' + (err.message || err));
  }
};

window.deleteSelectedLibraryRows = async function () {
  const keys = Object.entries(window.state.libSelectedIds || {}).filter(([, v]) => v).map(([k]) => k);
  if (keys.length === 0) { window.showToast('Chưa tick chọn dòng nào!'); return; }
  if (!confirm(`Xác nhận xóa ${keys.length} bài tập đã chọn?`)) return;

  window.showToast(`Đang xóa ${keys.length} mục...`);
  try {
    for (const rk of keys) {
      if (rk.startsWith('new_')) {
        window.state.libDraftRows = (window.state.libDraftRows || []).filter(r => r.id !== rk);
      } else if (rk.startsWith('vg_')) {
        const rawId = rk.slice(3);
        await deleteVocabGameDoc(rawId);
        const idx = window.VOCAB_GAMES.findIndex(g => String(g.id) === rawId);
        if (idx >= 0) window.VOCAB_GAMES.splice(idx, 1);
        if (window.state.libEdits) delete window.state.libEdits[rawId];
      } else if (rk.startsWith('as_')) {
        const rawId = rk.slice(3);
        const idx = window.ASSIGNMENTS.findIndex(a => String(a.id) === rawId);
        const oldTitle = idx >= 0 ? window.ASSIGNMENTS[idx].title : '';
        await deleteAssignmentDoc(rawId);
        await deleteSubmissionsByAssignment(rawId);
        if (idx >= 0) window.ASSIGNMENTS.splice(idx, 1);
        purgeDeletedAssignSubs(rawId, oldTitle);
        if (window.state.libEdits) delete window.state.libEdits[rawId];
      }
      delete window.state.libSelectedIds[rk];
    }
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast(`Đã xóa ${keys.length} mục!`);
  } catch (err) {
    window.showToast('Lỗi xóa hàng loạt: ' + (err.message || err));
  }
};

window.submitSmartPush = async function (ids) {
  if (!ids || !ids.length) { window.showToast('Chọn ít nhất 1 lớp!'); return; }
  const isVocabMode = document.getElementById('pushTabVocab')?.classList.contains('active') || window._pushMode === 'Đấu trường Từ vựng';
  if (isVocabMode) {
    let batch = window.state.mpVgBatch || [];
    if (batch.length === 0) {
      const raw = (document.getElementById('mpVgPaste')?.value || '').trim();
      if (raw && typeof window.parseVocabTableRows === 'function') {
        const rows = raw.split(/\r?\n/).map(line => line.includes('\t') ? line.split('\t') : line.split('|'));
        const words = window.parseVocabTableRows(rows);
        if (words.length >= 4) batch = [{ title: 'Từ vựng mới', words, openAt: '', closeAt: '' }];
      }
    }
    if (batch.length === 0) { window.showToast('Hãy chọn file Excel hoặc dán ít nhất 4 từ vựng!'); return; }
    const direction = document.getElementById('mpVgDir')?.value || 'en_vi';
    const mode = document.getElementById('mpVgMode')?.value || 'live';
    const resetWrong = Number(document.getElementById('mpVgReset')?.value || 1);
    const timeLimitType = document.getElementById('mpVgTimeType')?.value || 'none';
    const timeLimitVal = Number(document.getElementById('mpVgTimeVal')?.value || 0);
    window.showToast('Đang lưu phòng Đấu trường Từ vựng lên Firestore...');
    try {
      let created = 0;
      const baseTs = Date.now();
      const tasks = [];
      batch.forEach((b, bIdx) => {
        ids.forEach((cid, cIdx) => {
          const vgObj = {
            id: `vg_${baseTs}_${bIdx}_${cIdx}`,
            classId: cid,
            title: b.title || 'Bộ từ mới',
            direction,
            mode,
            resetWrong,
            timeLimitType,
            timeLimitVal,
            openAt: b.openAt || '',
            closeAt: b.closeAt || '',
            musicUrl: window.APP_SETTINGS?.vocabMusicUrl || '',
            status: 'open',
            words: b.words
          };
          tasks.push(saveVocabGame(vgObj).then(() => {
            if (!window.VOCAB_GAMES.some(x => x.id === vgObj.id)) window.VOCAB_GAMES.unshift(vgObj);
            created++;
          }));
        });
      });
      await Promise.all(tasks);
      window.state.mpVgBatch = [];
      window.closeModal();
      window.renderTeacher();
      window.showToast(`Đã giao ${created} phòng Đấu trường Từ vựng!`);
    } catch (err) {
      window.showToast('Lỗi lưu Đấu trường Từ vựng: ' + (err.message || err.code || err));
    }
    return;
  }

  const t = document.getElementById('pushTitle')?.value.trim() || 'Bài tập mới';
  const w = document.getElementById('pushWeek')?.value || window.WEEKS_LIST[0];
  const sess = document.getElementById('pushSession')?.value.trim() || 'Buổi 1';
  const mode = (document.getElementById('pushTabDictQa')?.classList.contains('active'))
    ? 'Nghe chép & Trả lời'
    : (document.getElementById('pushTabShadow')?.classList.contains('active') ? 'Nghe & Shadowing' : 'Trắc nghiệm');

  const isShadow = mode === 'Nghe & Shadowing';
  const isDictQa = mode === 'Nghe chép & Trả lời';
  const docxFile = document.getElementById(isShadow ? 'pushShadowDocx' : (isDictQa ? 'pushDictQaDocx' : 'pushQuizDocx'))?.files?.[0] || null;
  const audioFileObj = document.getElementById(isDictQa ? 'pushDictQaAudio' : 'pushShadowAudio')?.files?.[0] || null;

  window.showToast('Đang xử lý & lưu bài tập lên Firebase...');
  try {
    let wordFile = isShadow || isDictQa ? '' : 'De-bai.docx';
    let contentText = '';
    let questions = [];
    let lines = [];
    if (docxFile) {
      const parsed = await extractDocxText(docxFile);
      wordFile = parsed.name;
      contentText = parsed.contentText;
      if (mode === 'Trắc nghiệm' && contentText && typeof window.parseWordWorksheet === 'function') {
        questions = window.parseWordWorksheet(contentText);
      } else if (isShadow && contentText) {
        lines = parseShadowingLines(contentText);
      }
    }

    let audioUrl = '';
    if (audioFileObj) {
      window.showToast('Đang tải audio lên Cloudinary...');
      audioUrl = await uploadAudioToCloudinary(audioFileObj, audioFileObj.name);
    }

    const trTxt = isDictQa ? (document.getElementById('pushDictQaPaste')?.value || '').trim() : '';
    const spQs = isDictQa ? (document.getElementById('pushDictQaQuestions')?.value || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean) : [];
    const openAt = document.getElementById('pushOpenAt')?.value || '';
    const closeAt = document.getElementById('pushCloseAt')?.value || '';
    const dueLbl = closeAt ? (typeof window.formatScheduleShort === 'function' ? window.formatScheduleShort(closeAt) : closeAt) : 'Không giới hạn';

    const newAssign = {
      id: String(Date.now()),
      week: w,
      session: sess,
      sessionName: sess,
      classIds: ids,
      type: mode,
      title: t,
      wordFile,
      contentText,
      questions,
      lines,
      audioFile: audioUrl || (audioFileObj ? audioFileObj.name : ''),
      audioDataUrl: audioUrl,
      audioUrl,
      transcriptText: trTxt,
      speakingQuestions: spQs,
      qaCount: spQs.length || 3,
      openAt,
      closeAt,
      due: dueLbl,
      done: '0 HS',
      open: true
    };
    await createAssignment(newAssign);
    if (!window.ASSIGNMENTS.some(a => String(a.id) === newAssign.id)) {
      window.ASSIGNMENTS.unshift(newAssign);
    }
    window.state.expandedWeeks[w] = true;
    if (!window.state.expandedSessions) window.state.expandedSessions = {};
    window.state.expandedSessions[w + '::' + sess] = true;
    window.closeModal();
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast(`Đã giao bài "${t}" cho ${ids.length} lớp!`);
  } catch (err) {
    console.error('submitSmartPush error:', err);
    window.showToast('Lỗi giao bài: ' + (err.message || err.code || err));
  }
};

window.deleteAssignment = async function (assignId) {
  if (!confirm('Xóa bài tập này khỏi hệ thống?')) return;
  try {
    const idx = window.ASSIGNMENTS.findIndex(x => String(x.id) === String(assignId));
    const oldTitle = idx >= 0 ? window.ASSIGNMENTS[idx].title : '';
    await deleteAssignmentDoc(String(assignId));
    try { await deleteSubmissionsByAssignment(String(assignId)); } catch (_) {}
    if (idx >= 0) window.ASSIGNMENTS.splice(idx, 1);
    purgeDeletedAssignSubs(String(assignId), oldTitle);
    window.state.page = 'class';
    window.state.assignEditMode = false;
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã xóa bài tập!');
  } catch (err) {
    window.showToast('Lỗi xóa bài tập: ' + (err.message || err.code));
  }
};

window.saveAssignmentEdits = async function (assignId) {
  const a = window.ASSIGNMENTS.find(x => String(x.id) === String(assignId));
  if (!a) return;
  const title = (document.getElementById('assignEditTitle')?.value || a.title || '').trim();
  const cEl = document.getElementById('assignEditContent');
  const contentText = (cEl ? cEl.value : (a.contentText ?? '')).trim();
  const patch = { title, contentText };
  if ((a.type || '').includes('Trắc nghiệm') && cEl && typeof window.parseWordWorksheet === 'function') {
    const parsedQs = window.parseWordWorksheet(contentText);
    if (parsedQs.length > 0) patch.questions = parsedQs;
  } else if ((a.type || '').includes('Shadowing') && cEl) {
    patch.lines = parseShadowingLines(contentText);
  }
  const trEl = document.getElementById('assignEditTranscript');
  const sqEl = document.getElementById('assignEditSpeakingQs');
  if ((a.type || '') === 'Nghe chép & Trả lời' || trEl || sqEl) {
    if (trEl) patch.transcriptText = trEl.value.trim();
    if (sqEl) {
      const sqs = sqEl.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      patch.speakingQuestions = sqs;
      patch.qaCount = sqs.length || 3;
    }
  }
  if (Array.isArray(a.questions) && a.questions.length > 0 && !patch.questions) {
    const editedQs = a.questions.map(q => {
      const pEl = document.getElementById('eq-p-' + q.id);
      return pEl ? { ...q, prompt: pEl.value } : q;
    });
    patch.questions = editedQs;
  }
  try {
    await updateAssignment(String(assignId), patch);
    Object.assign(a, patch);
    window.state.assignEditMode = false;
    window.renderTeacher();
    window.showToast('Đã lưu thay đổi bài tập!');
  } catch (err) {
    window.showToast('Lỗi lưu bài tập: ' + (err.message || err.code));
  }
};

window.saveEditClass = async function (clsId) {
  const cls = window.CLASSES.find(c => c.id === clsId);
  if (!cls) return;
  const n = document.getElementById('ecName')?.value.trim();
  if (!n) { window.showToast('Tên lớp không được để trống!'); return; }
  const daysRaw = (document.getElementById('ecDays')?.value || '').split(',').map(x => x.trim()).filter(Boolean);
  const nextDays = daysRaw.length ? daysRaw : cls.days;
  const nextTime = document.getElementById('ecTime')?.value.trim() || cls.time;
  try {
    const updated = { ...cls, name: n, days: nextDays, time: nextTime };
    await createClass(updated);
    cls.name = n;
    cls.days = nextDays;
    cls.time = nextTime;
    window.closeModal();
    window.renderTeacher();
    window.showToast('Đã cập nhật lớp ' + n);
  } catch (err) {
    window.showToast('Lỗi cập nhật lớp: ' + (err.message || err.code));
  }
};

window.saveNewClass = async function () {
  const lvName = document.getElementById('ncLevel')?.value.trim() || 'LV1 · Tiếng Anh Nền tảng';
  const name = document.getElementById('ncName')?.value.trim();
  const time = document.getElementById('ncTime')?.value.trim() || '19:30';
  if (!name) { window.showToast('Vui lòng nhập tên lớp!'); return; }
  try {
    let lv = window.LEVELS.find(l => l.name.toLowerCase() === lvName.toLowerCase());
    if (!lv) {
      lv = { id: 'LV' + (window.LEVELS.length + 1), name: lvName };
      await createLevel(lv);
      window.LEVELS.push(lv);
    }
    const id = 'C' + Date.now().toString().slice(-4);
    const cls = { id, levelId: lv.id, name, days: ['T2', 'T4'], time, startDate: '2026-09-01', endDate: '2027-01-01', pinned: false };
    await createClass(cls);
    window.CLASSES.push({ ...cls, students: 0, submitted: 0, avg: 0, unsubmitted: 0, flagged: 0 });
    window.closeModal();
    window.renderTeacher();
    window.showToast('Đã tạo ' + name);
  } catch (err) {
    window.showToast('Lỗi tạo lớp: ' + (err.message || err.code));
  }
};

window.approvePending = async function (pid) {
  if (window.CLASSES.length === 0) {
    window.showToast('Chưa có lớp học nào! Vui lòng tạo lớp trước khi duyệt học viên.');
    return;
  }
  const sel = document.getElementById('sel-' + pid);
  const clsId = sel ? sel.value : '';
  const clsExists = window.CLASSES.find(c => c.id === clsId);
  if (!clsExists) { window.showToast('Lớp đã chọn không tồn tại!'); return; }
  const idx = window.PENDING_STUDENTS.findIndex(x => String(x.id) === String(pid));
  if (idx < 0) return;
  const p = window.PENDING_STUDENTS[idx];
  try {
    const stuObj = { classId: clsId, name: p.name, email: p.email, phone: p.phone || '', totalSessions: 15 };
    const newId = await addStudent(stuObj);
    await deletePendingStudent(p.email || pid);
    window.PENDING_STUDENTS.splice(idx, 1);
    window.STUDENTS.unshift({ id: newId, ...stuObj, done: '0/0', avg: 0, tier: 'chualam', present: 0, absent: 0, todayAtt: 'present', flagNote: '', subs: [] });
    recomputeDerivedStats();
    saveSessionCache();
    window.renderTeacher();
    window.showToast('Đã duyệt ' + p.name + ' vào ' + clsExists.name + '!');
  } catch (err) {
    window.showToast('Lỗi duyệt học viên: ' + (err.message || err.code));
  }
};

window.rejectPending = async function (pid) {
  const idx = window.PENDING_STUDENTS.findIndex(x => String(x.id) === String(pid));
  if (idx < 0) return;
  const p = window.PENDING_STUDENTS[idx];
  try {
    await deletePendingStudent(p.email || pid);
    window.PENDING_STUDENTS.splice(idx, 1);
    saveSessionCache();
    window.renderTeacher();
    window.showToast('Đã từ chối yêu cầu của ' + p.name);
  } catch (err) {
    window.showToast('Lỗi xóa yêu cầu: ' + (err.message || err.code));
  }
};

window.kickStudent = async function (id) {
  const idx = window.STUDENTS.findIndex(s => String(s.id) === String(id));
  if (idx < 0) return;
  const stu = window.STUDENTS[idx];
  if (!confirm(`Xóa học viên ${stu.name} khỏi lớp?`)) return;
  try {
    await deleteStudent(stu.email || stu.id);
    window.STUDENTS.splice(idx, 1);
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã xóa ' + stu.name + ' khỏi lớp.');
  } catch (err) {
    window.showToast('Lỗi xóa học viên: ' + (err.message || err.code));
  }
};

window.addManualStudent = async function () {
  const name = document.getElementById('addStuName')?.value.trim();
  const phone = document.getElementById('addStuPhone')?.value.trim() || '';
  const email = document.getElementById('addStuEmail')?.value.trim().toLowerCase();
  const classId = document.getElementById('addStuClass')?.value || window.CLASSES[0]?.id;
  if (!name || !email || !classId) { window.showToast('Vui lòng nhập đủ Họ tên, Gmail và Lớp!'); return; }
  try {
    const stuObj = { classId, name, email, phone, totalSessions: 15 };
    const newId = await addStudent(stuObj);
    window.STUDENTS.unshift({ id: newId, ...stuObj, done: '0/0', avg: 0, tier: 'chualam', present: 0, absent: 0, todayAtt: 'present', flagNote: '', subs: [] });
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã thêm học viên ' + name);
  } catch (err) {
    window.showToast('Lỗi thêm học viên: ' + (err.message || err.code));
  }
};

window.addStaffPermission = async function () {
  const email = document.getElementById('stfEmail')?.value.trim().toLowerCase();
  const name = document.getElementById('stfName')?.value.trim() || email;
  const role = document.getElementById('stfRole')?.value || 'Giáo viên phụ';
  if (!email) { window.showToast('Vui lòng nhập Gmail!'); return; }
  const allowedClasses = role === 'Admin' ? ['ALL'] : [window.CLASSES[0]?.id || 'ALL'];
  try {
    await upsertStaffPermission({ email, name, role, allowedClasses });
    const ex = window.STAFF_PERMISSIONS.find(s => s.email.toLowerCase() === email);
    if (ex) Object.assign(ex, { name, role, allowedClasses });
    else window.STAFF_PERMISSIONS.push({ email, name, role, allowedClasses });
    window.renderTeacher();
    window.showToast('Đã cấp quyền cho ' + email);
  } catch (err) {
    window.showToast('Lỗi cấp quyền: ' + (err.message || err.code));
  }
};

window.getActiveExamQuestions = function () {
  const a = window.ASSIGNMENTS.find(x => String(x.id) === String(window.state.examAssignId || window.state.assignId || window.state.currentAssignId));
  if (a) return Array.isArray(a.questions) ? a.questions : [];
  return [];
};

window.startExam = function (assignId) {
  if (assignId) {
    window.state.examAssignId = assignId;
    window.state.currentAssignId = assignId;
  } else {
    window.state.examAssignId = window.state.examAssignId || window.state.currentAssignId || window.ASSIGNMENTS[0]?.id || '';
  }
  window.state.stuPageMode = 'exam';
  window.state.examAnswers = {};
  window.state.examSubmitted = false;
  window.state.examWritingAi = {};
  window.state.examAiGrading = false;
  window.state.examFilter = 'all';
  window.state.examSeconds = 0;
  window.state.examSectionIdx = 0;
  clearInterval(window.state.examTimerRef);
  window.state.examTimerRef = setInterval(() => {
    window.state.examSeconds++;
    const el = document.getElementById('examTimerText');
    if (el) el.textContent = String(Math.floor(window.state.examSeconds / 60)).padStart(2, '0') + ':' + String(window.state.examSeconds % 60).padStart(2, '0');
  }, 1000);
  window.renderStudent();
};

async function persistStudentSubmission(stu, rawSubDoc) {
  if (!stu || !rawSubDoc) return;
  const subDoc = {
    ...rawSubDoc,
    id: String(rawSubDoc.id),
    studentId: String(stu.id),
    studentEmail: (stu.email || '').trim().toLowerCase(),
    studentName: stu.name || rawSubDoc.studentName || '',
    classId: stu.classId || rawSubDoc.classId || '',
    assignmentId: String(rawSubDoc.assignmentId || '')
  };
  const exIdx = window.SUBMISSIONS.findIndex(x => String(x.id) === subDoc.id);
  if (exIdx >= 0) window.SUBMISSIONS[exIdx] = subDoc;
  else window.SUBMISSIONS.unshift(subDoc);

  const curSubs = Array.isArray(stu.subs) ? [...stu.subs] : [];
  const sIdx = curSubs.findIndex(x => String(x.id) === subDoc.id || (subDoc.assignmentId && String(x.assignmentId) === subDoc.assignmentId));
  if (sIdx >= 0) curSubs[sIdx] = subDoc;
  else curSubs.unshift(subDoc);
  stu.subs = curSubs;
  const clsAssigns = window.ASSIGNMENTS.filter(a => Array.isArray(a.classIds) && a.classIds.includes(stu.classId));
  const doneCount = new Set(curSubs.map(x => String(x.assignmentId || x.title || ''))).size;
  stu.done = `${doneCount}/${clsAssigns.length}`;
  const nums = curSubs.map(x => parseFloat(String(x.score || '').split('/')[0])).filter(n => !Number.isNaN(n));
  stu.avg = nums.length ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1)) : 0;
  stu.tier = stu.avg >= 8.5 ? 'gioi' : (stu.avg >= 6.5 ? 'kha' : 'yeu');
  recomputeDerivedStats();

  await saveSubmission(subDoc);
  try {
    await addStudent({ ...stu, subs: stu.subs, avg: stu.avg, done: stu.done, tier: stu.tier });
  } catch (stuErr) {
    console.warn('persistStudentSubmission update student stats error:', stuErr);
  }
}

window.submitExam = async function () {
  const assign = window.ASSIGNMENTS.find(a => String(a.id) === String(window.state.examAssignId || window.state.currentAssignId)) || window.ASSIGNMENTS[0];
  const stu = window.state.currentStudent;
  if (!confirm('Sau khi nộp bài sẽ khóa và không thể làm lại. Bạn chắc chắn muốn nộp?')) return;

  clearInterval(window.state.examTimerRef);
  window.state.examSubmitted = true;
  window.state.examWritingAi = {};

  const activeQs = window.getActiveExamQuestions();
  const objQs = activeQs.filter(q => q.type !== 'writing');
  const wrQs = activeQs.filter(q => q.type === 'writing');
  let rightCount = 0;
  let blankCount = 0;
  const compactAnswers = {};
  activeQs.forEach(q => {
    const raw = (window.state.examAnswers[q.id] || '').trim();
    compactAnswers[q.id] = raw;
    if (!raw) blankCount++;
    if (q.type !== 'writing' && q.ans && String(q.ans).trim() && raw.toLowerCase() === String(q.ans).trim().toLowerCase()) {
      rightCount++;
    }
  });

  if (wrQs.length > 0) {
    window.state.examAiGrading = true;
    window.renderStudent();
    window.showToast(`Đang nhờ AI chấm ${wrQs.length} câu Tự luận...`);
    await Promise.all(wrQs.map(async (q) => {
      const rawAns = compactAnswers[q.id] || '';
      try {
        const resp = await fetch('/api/grade-speaking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'grade_writing',
            question: q.prompt || '',
            studentAnswer: rawAns,
            passageContext: q.passage || ''
          })
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data?.error || 'Lỗi chấm AI');
        window.state.examWritingAi[q.id] = {
          score: data.score || '0.0',
          contentFeedback: data.contentFeedback || '',
          grammarFeedback: data.grammarFeedback || '',
          betterSentence: data.betterSentence || '',
          feedback: data.feedback || ''
        };
      } catch (err) {
        window.state.examWritingAi[q.id] = {
          score: rawAns ? '5.0' : '0.0',
          contentFeedback: rawAns ? 'Chưa kết nối được AI chấm chi tiết.' : 'Học viên bỏ trống câu trả lời.',
          grammarFeedback: '',
          betterSentence: '',
          feedback: err?.message || 'Lỗi chấm AI'
        };
      }
    }));
    window.state.examAiGrading = false;
  }

  const objScore10 = objQs.length > 0 ? (rightCount / objQs.length) * 10 : 0;
  const wrScore10 = wrQs.length > 0
    ? (wrQs.reduce((sum, q) => sum + Number(window.state.examWritingAi[q.id]?.score || 0), 0) / wrQs.length)
    : 0;
  const rawScore10 = (objQs.length > 0 && wrQs.length > 0)
    ? (0.6 * objScore10 + 0.4 * wrScore10)
    : (wrQs.length > 0 ? wrScore10 : objScore10);
  const scoreNum = Number(rawScore10.toFixed(1));
  const mins = String(Math.floor(window.state.examSeconds / 60)).padStart(2, '0');
  const secs = String(window.state.examSeconds % 60).padStart(2, '0');

  if (stu && assign) {
    const subId = `${stu.id}_${assign.id}`;
    const existingSub = window.SUBMISSIONS.find(x => String(x.id) === subId)
      || (Array.isArray(stu.subs) ? stu.subs.find(x => String(x.assignmentId) === String(assign.id) || (assign.title && x.title === assign.title)) : null);
    const nextAttempts = (existingSub ? Math.max(1, Number(existingSub.attemptsCount || 1)) : 0) + 1;
    const subDoc = {
      id: subId,
      studentId: String(stu.id),
      studentName: stu.name,
      classId: stu.classId,
      assignmentId: String(assign.id),
      title: assign.title,
      type: 'exam',
      score: `${scoreNum}/10`,
      duration: `${mins}:${secs}`,
      flag: window.state.examSeconds < 20 ? `Nộp trong ${window.state.examSeconds} giây` : '',
      answers: compactAnswers,
      writingAi: window.state.examWritingAi,
      questionDetails: activeQs.map(q => ({
        id: q.id,
        qNum: q.qNum || '',
        type: q.type || 'mc',
        prompt: q.prompt || '',
        ans: q.ans || ''
      })),
      locked: true,
      attemptsCount: nextAttempts
    };
    try {
      await persistStudentSubmission(stu, subDoc);
    } catch (err) {
      console.error('submitExam save error:', err);
      window.showToast('Đã chấm điểm nhưng lỗi lưu Firestore: ' + (err.message || err.code));
    }
  }

  window.renderStudent();
  window.showToast(`Đã nộp bài: ${scoreNum}/10 điểm!`);
};

let _shadowMediaRec = null;
let _shadowStopPromise = null;
let _shadowRecTimer = null;

function _fmtShadowSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

window.stopSpeechShadowing = function () {
  clearInterval(_shadowRecTimer);
  _shadowRecTimer = null;
  if (_shadowMediaRec && _shadowMediaRec.state === 'recording') {
    try { _shadowMediaRec.stop(); } catch (_) {}
  }
};

window.startSpeechShadowing = async function (lineId, expectedText) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    window.showToast('Trình duyệt không hỗ trợ thu âm Micro.');
    return;
  }
  if (!window.state.speechBlobs) window.state.speechBlobs = {};
  if (!window.state.speechLocalUrls) window.state.speechLocalUrls = {};
  if (!window.state.speechAudioUrls) window.state.speechAudioUrls = {};

  if (_shadowMediaRec && _shadowMediaRec.state === 'recording') {
    window.stopSpeechShadowing();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    const mr = new MediaRecorder(stream);
    _shadowMediaRec = mr;
    window.state.speechListening = true;
    window.state.shadowRecSeconds = 0;
    clearInterval(_shadowRecTimer);
    _shadowRecTimer = setInterval(() => {
      if (!window.state.speechListening) {
        clearInterval(_shadowRecTimer);
        _shadowRecTimer = null;
        return;
      }
      window.state.shadowRecSeconds = (window.state.shadowRecSeconds || 0) + 1;
      const tEl = document.getElementById('shadowRecTimer');
      if (tEl) tEl.textContent = _fmtShadowSec(window.state.shadowRecSeconds);
    }, 1000);
    window.renderStudent();

    _shadowStopPromise = new Promise((resolve) => {
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = async () => {
        clearInterval(_shadowRecTimer);
        _shadowRecTimer = null;
        window.state.shadowRecSeconds = 0;
        try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
        window.state.speechListening = false;
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          window.state.speechBlobs[lineId] = blob;
          window.state.speechLocalUrls[lineId] = URL.createObjectURL(blob);
          window.state.speechUploading = lineId;
          window.renderStudent();

          const stu = window.state.currentStudent;
          const [uploadedUrl, gradeRes] = await Promise.all([
            uploadAudioToCloudinary(blob, `shadow_${stu?.id || 'stu'}_${lineId}_${Date.now()}.webm`).catch(() => ''),
            (async () => {
              try {
                const audioBase64 = await blobToBase64(blob);
                const resp = await fetch('/api/grade-speaking', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    audioBase64,
                    mimeType: blob.type || 'audio/webm',
                    question: expectedText,
                    transcriptContext: expectedText
                  })
                });
                if (!resp.ok) return null;
                return await resp.json();
              } catch (_) {
                return null;
              }
            })()
          ]);

          if (uploadedUrl) {
            window.state.speechAudioUrls[lineId] = uploadedUrl;
          }
          if (gradeRes && gradeRes.transcript) {
            const spoken = gradeRes.transcript === 'Không nghe rõ / Nói chưa đúng câu' ? '' : gradeRes.transcript;
            window.state.speechInputs[lineId] = gradeRes.transcript;
            window.state.speechResults[lineId] = window.compareWords(expectedText, spoken);
          }
          window.state.speechUploading = null;
          window.renderStudent();
          window.showToast('Đã lưu & chấm xong câu đọc!');
        } else {
          window.renderStudent();
        }
        resolve();
      };
    });
    mr.start(200);
  } catch (err) {
    window.state.speechListening = false;
    window.renderStudent();
    window.showToast('Vui lòng cấp quyền Micro để thu âm!');
  }
};

window.submitShadowingWork = async function () {
  if (_shadowMediaRec && _shadowMediaRec.state === 'recording') {
    window.stopSpeechShadowing();
  }
  if (_shadowStopPromise) {
    try { await _shadowStopPromise; } catch (_) {}
  }
  const activeShadowAssign = window.ASSIGNMENTS.find(x => String(x.id) === String(window.state.shadowAssignId)) || window.ASSIGNMENTS.find(x => (x.type || '').includes('Shadowing')) || null;
  const activeLines = activeShadowAssign
    ? (Array.isArray(activeShadowAssign.lines) ? activeShadowAssign.lines : [])
    : (window.SHADOWING_LINES || []);

  const stu = window.state.currentStudent;
  const blobs = window.state.speechBlobs || {};
  const audioUrls = window.state.speechAudioUrls || {};
  const hasAnyAudio = activeLines.some(ln => !audioUrls[ln.id] && blobs[ln.id] && blobs[ln.id].size > 0);
  if (hasAnyAudio) {
    window.showToast('Đang tải file ghi âm Shadowing lên Cloudinary...');
  }

  let totalPct = 0;
  let counted = 0;
  let firstAudioUrl = '';

  const lineDetails = await Promise.all(activeLines.map(async (ln) => {
    const dText = window.state.dictationInputs[ln.id] || '';
    const dRes = dText.trim() ? window.compareWords(ln.en, dText) : null;
    const sText = window.state.speechInputs[ln.id] || '';
    const sRes = window.state.speechResults[ln.id] || (sText.trim() ? window.compareWords(ln.en, sText) : null);
    const bestPct = Math.max(dRes ? dRes.pct : 0, sRes ? sRes.pct : 0);
    if (dRes || sRes) { totalPct += bestPct; counted++; }

    let lineAudioUrl = audioUrls[ln.id] || '';
    const blob = blobs[ln.id];
    if (!lineAudioUrl && blob && blob.size > 0) {
      try {
        lineAudioUrl = await uploadAudioToCloudinary(blob, `shadow_${stu?.id || 'stu'}_${ln.id}_${Date.now()}.webm`);
        audioUrls[ln.id] = lineAudioUrl;
      } catch (err) {
        console.warn('Upload shadowing line audio failed:', err);
      }
    }
    if (!firstAudioUrl && lineAudioUrl) firstAudioUrl = lineAudioUrl;

    return {
      id: ln.id, en: ln.en,
      dictText: dText, dictPct: dRes ? dRes.pct : 0, dictMissed: dRes ? dRes.missed : [],
      speechText: sText, speechPct: sRes ? sRes.pct : 0, speechMissed: sRes ? sRes.missed : [],
      audioUrl: lineAudioUrl
    };
  }));

  if (!firstAudioUrl) {
    const found = lineDetails.find(x => x.audioUrl);
    if (found) firstAudioUrl = found.audioUrl;
  }

  const finalScore = counted ? ((totalPct / Math.max(1, activeLines.length)) / 10).toFixed(1) : '0.0';

  if (stu && activeShadowAssign) {
    try {
      const subId = `${stu.id}_${activeShadowAssign.id}`;
      const subDoc = {
        id: subId,
        studentId: stu.id,
        studentName: stu.name,
        classId: stu.classId,
        assignmentId: activeShadowAssign.id,
        title: activeShadowAssign.title,
        type: 'shadow',
        score: `${finalScore}/10`,
        audioUrl: firstAudioUrl,
        lineDetails,
        locked: true
      };
      await persistStudentSubmission(stu, subDoc);
    } catch (err) {
      console.error('submitShadowingWork save error:', err);
    }
  }
  window.showToast('Đã nộp bài Shadowing: ' + finalScore + '/10 điểm!');
};

window.submitSpeakingQA = async function (assignId, qLen) {
  const recs = (window.state.speakingRecords && window.state.speakingRecords[assignId]) || {};
  const count = Object.keys(recs).length;
  if (count === 0) { window.showToast('Bạn chưa ghi âm câu nào!'); return; }

  const dqAssign = window.ASSIGNMENTS.find(x => String(x.id) === String(assignId)) || {};
  const spQs = Array.from({ length: qLen }, (_, i) => (dqAssign.speakingQuestions && dqAssign.speakingQuestions[i]) || ('Câu hỏi ' + (i + 1) + ' trong Audio'));
  const transcriptContext = dqAssign.transcriptText || '';
  const dictVal = (window.state.dictQaTexts && window.state.dictQaTexts[assignId]) || '';

  if (!window.state.speakingSubmitted) window.state.speakingSubmitted = {};
  if (!window.state.speakingGrades) window.state.speakingGrades = {};
  window.state.speakingGrades[assignId] = {};
  window.state.speakingGrading = 'Đang chấm bài (khoảng 5–10 giây)...';
  window.renderStudent();

  try {
    const results = await Promise.all(
      Array.from({ length: qLen }, async (_, i) => {
        const rec = recs[i];
        if (!rec || !rec.blob) {
          return {
            idx: i,
            grade: {
              score: '0.0',
              transcript: '(Chưa ghi âm)',
              feedback: 'Chưa có câu trả lời cho câu hỏi này.'
            }
          };
        }
        const audioBase64 = await blobToBase64(rec.blob);
        const resp = await fetch('/api/grade-speaking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: rec.blob.type || 'audio/webm',
            question: spQs[i],
            transcriptContext
          })
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data?.error || ('HTTP ' + resp.status));
        }
        const sc = Number(data.score);
        const safeScore = Number.isFinite(sc) ? Math.min(10, Math.max(0, sc)).toFixed(1) : '0.0';
        return {
          idx: i,
          grade: {
            score: safeScore,
            transcript: data.transcript || '(Không có nội dung)',
            feedback: data.feedback || ''
          }
        };
      })
    );

    let sumScore = 0;
    results.forEach(({ idx, grade }) => {
      window.state.speakingGrades[assignId][idx] = grade;
      sumScore += parseFloat(grade.score);
    });

    const avgScore = (sumScore / Math.max(1, qLen)).toFixed(1);
    window.state.speakingSubmitted[assignId] = true;

    const stu = window.state.currentStudent;
    if (stu) {
      const subId = `${stu.id}_${assignId}`;
      const qaResults = results.map(({ idx, grade }) => ({
        question: spQs[idx] || ('Câu ' + (idx + 1)),
        score: grade.score,
        transcript: grade.transcript,
        feedback: grade.feedback
      }));
      const subDoc = {
        id: subId,
        studentId: stu.id,
        studentName: stu.name,
        classId: stu.classId,
        assignmentId: String(assignId),
        title: dqAssign.title || 'Nghe chép & Trả lời',
        type: 'speaking_qa',
        score: `${avgScore}/10`,
        dictationText: dictVal,
        grades: window.state.speakingGrades[assignId],
        qaResults,
        locked: true
      };
      await persistStudentSubmission(stu, subDoc);
    }

    window.state.speakingGrading = '';
    window.renderStudent();
    window.showToast(`Đã chấm xong (${avgScore}/10) và khóa bài thành công!`);
  } catch (err) {
    console.error('submitSpeakingQA error:', err);
    window.state.speakingGrading = '';
    window.renderStudent();
    window.showToast('Lỗi chấm điểm Speaking: ' + (err.message || err));
  }
};

// =========================================================================
// ĐẤU TRƯỜNG TỪ VỰNG: NHẠC CHUNG (CLOUDINARY + FIRESTORE) & LIVE WATCH
// =========================================================================
document.addEventListener('change', async (e) => {
  const target = e.target;
  if (!target || target.id !== 'globalMusicFile') return;
  const file = target.files && target.files[0];
  if (!file) return;
  window.showToast('Đang tải file nhạc MP3 lên Cloudinary...');
  try {
    const url = await uploadAudioToCloudinary(file, file.name);
    const urlInput = document.getElementById('globalMusicUrl');
    if (urlInput) urlInput.value = url;
    window.showToast('Đã tải nhạc lên! Bấm "Lưu nhạc chung" để áp dụng.');
  } catch (err) {
    window.showToast('Lỗi tải nhạc lên Cloudinary: ' + (err.message || err));
  }
});

window.saveGlobalVocabMusic = async function () {
  const u = (document.getElementById('globalMusicUrl')?.value || '').trim();
  try {
    await saveVocabConfig({ vocabMusicUrl: u });
    window.APP_SETTINGS.vocabMusicUrl = u;
    window.closeModal();
    window.renderTeacher();
    window.showToast('Đã lưu nhạc nền chung lên hệ thống!');
  } catch (err) {
    window.showToast('Lỗi lưu nhạc nền: ' + (err.message || err.code || err));
  }
};

window.createQuickVocabFromPaste = async function (clsId) {
  const raw = (document.getElementById('vgExcelPaste')?.value || '').trim();
  if (!raw) { window.showToast('Hãy dán 3 cột từ Excel vào ô trước!'); return; }
  const rows = raw.split(/\r?\n/).map(line => line.includes('\t') ? line.split('\t') : line.split('|'));
  const words = typeof window.parseVocabTableRows === 'function' ? window.parseVocabTableRows(rows) : [];
  if (words.length < 4) { window.showToast('Cần ít nhất 4 từ vựng!'); return; }
  const title = (document.getElementById('vgQuickTitle')?.value || '').trim() || 'Bộ từ mới';
  window.state.vgBatchPreview = [{ title, words, openAt: '', closeAt: '' }];
  await window.saveBatchVocabGames(clsId);
};

window.saveBatchVocabGames = async function (clsId) {
  const batch = window.state.vgBatchPreview || [];
  if (batch.length === 0) { window.showToast('Chưa có bộ từ nào!'); return; }
  const cfg = typeof window.getVgConfig === 'function'
    ? window.getVgConfig(clsId)
    : { direction: 'en_vi', mode: 'live', resetWrong: 1, timeLimitType: 'none', timeLimitVal: 0, targetClassIds: [clsId] };
  const clsIds = (cfg.targetClassIds && cfg.targetClassIds.length) ? cfg.targetClassIds : [clsId];
  window.showToast('Đang tạo phòng Đấu trường Từ vựng...');
  try {
    let created = 0;
    const baseTs = Date.now();
    const tasks = [];
    batch.forEach((b, bIdx) => {
      clsIds.forEach((cid, cIdx) => {
        const vgObj = {
          id: `vg_${baseTs}_${bIdx}_${cIdx}`,
          classId: cid,
          title: b.title || 'Bộ từ mới',
          gameType: cfg.gameType || 'both',
          direction: cfg.direction,
          mode: cfg.mode,
          resetWrong: cfg.resetWrong,
          timeLimitType: cfg.timeLimitType,
          timeLimitVal: cfg.timeLimitVal,
          openAt: b.openAt || '',
          closeAt: b.closeAt || '',
          musicUrl: window.APP_SETTINGS?.vocabMusicUrl || '',
          status: 'open',
          words: b.words
        };
        tasks.push(saveVocabGame(vgObj).then(() => {
          if (!window.VOCAB_GAMES.some(x => x.id === vgObj.id)) window.VOCAB_GAMES.unshift(vgObj);
          created++;
        }));
      });
    });
    await Promise.all(tasks);
    window.state.vgBatchPreview = [];
    window.renderTeacher();
    window.showToast(`Đã tạo ${created} phòng Đấu trường Từ vựng!`);
  } catch (err) {
    window.showToast('Lỗi tạo phòng Đấu trường: ' + (err.message || err.code || err));
  }
};

window.toggleVocabGameStatus = async function (vgId) {
  const g = window.VOCAB_GAMES.find(x => x.id === vgId);
  if (!g) return;
  const nextStatus = g.status === 'open' ? 'closed' : 'open';
  try {
    await saveVocabGame({ ...g, status: nextStatus });
    g.status = nextStatus;
    window.renderTeacher();
  } catch (err) {
    window.showToast('Lỗi cập nhật trạng thái phòng: ' + (err.message || err));
  }
};

window.deleteVocabGame = async function (vgId) {
  if (!confirm('Xóa phòng Đấu trường Từ vựng này?')) return;
  try {
    await deleteVocabGameDoc(vgId);
    const idx = window.VOCAB_GAMES.findIndex(x => x.id === vgId);
    if (idx >= 0) window.VOCAB_GAMES.splice(idx, 1);
    window.renderTeacher();
    window.showToast('Đã xóa phòng Đấu trường!');
  } catch (err) {
    window.showToast('Lỗi xóa phòng: ' + (err.message || err));
  }
};

window.openTeacherVocabWatch = function (vgId) {
  if (unsubscribeVocabLive) { try { unsubscribeVocabLive(); } catch (_) {} unsubscribeVocabLive = null; }
  window.state.watchVocabGameId = vgId;
  window.state.watchMusicOn = false;
  if (typeof window.stopVrMusic === 'function') window.stopVrMusic();
  unsubscribeVocabLive = subscribeVocabLivePlayers(vgId, (peers) => {
    window.VOCAB_LIVE_PEERS[vgId] = peers;
    if (window.state.watchVocabGameId === vgId) window.renderTeacher();
  });
  window.renderTeacher();
};

window.closeTeacherVocabWatch = function () {
  if (unsubscribeVocabLive) { try { unsubscribeVocabLive(); } catch (_) {} unsubscribeVocabLive = null; }
  window.state.watchVocabGameId = null;
  window.state.watchMusicOn = false;
  if (typeof window.stopVrMusic === 'function') window.stopVrMusic();
  window.renderTeacher();
};

const _origStartVocabRace = window.startVocabRace;
if (typeof _origStartVocabRace === 'function') {
  window.startVocabRace = function (vgId) {
    _origStartVocabRace(vgId);
    const stu = window.state.currentStudent;
    const vr = window.state.vocabRace;
    if (stu && vr) {
      upsertVocabLivePlayer(vgId, stu.id, {
        name: stu.name,
        progress: 0,
        total: vr.deck?.length || 0,
        wrongCount: 0,
        done: false
      });
    }
  };
}

const _origPickVocabOption = window.pickVocabOption;
if (typeof _origPickVocabOption === 'function') {
  window.pickVocabOption = function (idx) {
    _origPickVocabOption(idx);
    const stu = window.state.currentStudent;
    const vr = window.state.vocabRace;
    if (stu && vr && vr.gameId) {
      setTimeout(() => {
        const curVr = window.state.vocabRace;
        if (!curVr) return;
        upsertVocabLivePlayer(curVr.gameId, stu.id, {
          name: stu.name,
          progress: curVr.progress || 0,
          total: curVr.deck?.length || 0,
          wrongCount: curVr.wrongCount || 0,
          done: !!curVr.done
        });
      }, 80);
    }
  };
}

window.updateLevelDoc = async function (lv) {
  if (!lv || !lv.id) return;
  try {
    await createLevel({ id: lv.id, name: lv.name });
  } catch (err) {
    window.showToast('Lỗi lưu Level lên Firestore: ' + (err.message || err.code || err));
  }
};

window.deleteLevelDoc = async function (lvId) {
  if (!lvId) return;
  try {
    await deleteLevel(lvId);
  } catch (err) {
    window.showToast('Lỗi xóa Level trên Firestore: ' + (err.message || err.code || err));
  }
};

window.saveClassAttendance = async function (clsId) {
  const cid = clsId || window.state.selectedClassId;
  const dateStr = window.state.attDate;
  if (!cid || !dateStr) { window.showToast('Thiếu lớp hoặc ngày điểm danh!'); return; }
  const key = `${cid}_${dateStr}`;
  const draft = (window.state.attDraft && window.state.attDraft[key]) ? window.state.attDraft[key] : {};
  const records = {};
  (window.STUDENTS || []).filter(s => s.classId === cid).forEach(s => {
    const sid = String(s.id);
    const val = draft[sid] || s.todayAtt || '';
    if (val) records[sid] = val;
  });
  try {
    await saveAttendance(cid, dateStr, records);
    const docId = `${cid}_${dateStr}`;
    const entry = { id: docId, classId: cid, date: dateStr, records };
    const exIdx = (window.ATTENDANCE_LOGS || []).findIndex(d => d.id === docId || (d.classId === cid && d.date === dateStr));
    if (exIdx >= 0) window.ATTENDANCE_LOGS[exIdx] = entry;
    else window.ATTENDANCE_LOGS.unshift(entry);
    window.renderTeacher();
    window.showToast('Đã lưu điểm danh ngày ' + dateStr);
  } catch (err) {
    window.showToast('Lỗi lưu điểm danh: ' + (err.message || err.code || err));
  }
};

async function compressBrandImageIfNeeded(file, maxW = 1400) {
  if (!file || file.size <= 650 * 1024) return file;
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxW / Math.max(1, img.width));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => resolve(blob || file), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

window.uploadBrandImage = async function (kind, input) {
  const file = input && input.files && input.files[0];
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
    window.showToast('Chỉ hỗ trợ file ảnh .jpg, .png hoặc .webp!');
    return;
  }
  window.showToast('Đang tải ảnh lên Cloudinary...');
  try {
    const payload = await compressBrandImageIfNeeded(file, kind === 'avatar' ? 600 : 1400);
    const url = await uploadImageToCloudinary(payload, file.name || (kind + '.jpg'));
    const patch = kind === 'avatar' ? { brandAvatarUrl: url } : { brandBannerUrl: url };
    applyBrandingData(patch);
    await saveBrandingConfig(patch);
    saveSessionCache();
    window.renderTeacher();
    window.showToast('Đã cập nhật ảnh thành công!');
  } catch (err) {
    window.showToast('Lỗi upload ảnh: ' + (err.message || err));
  } finally {
    if (input) input.value = '';
  }
};

window.resetBrandImage = async function (kind) {
  const patch = kind === 'avatar' ? { brandAvatarUrl: '' } : { brandBannerUrl: '' };
  applyBrandingData(patch);
  try {
    await saveBrandingConfig(patch);
    saveSessionCache();
    window.renderTeacher();
    window.showToast('Đã khôi phục ảnh mặc định!');
  } catch (err) {
    window.showToast('Lỗi khôi phục ảnh: ' + (err.message || err));
  }
};

window.toggleStudentBannerDisplay = async function (checked) {
  const patch = { showStudentBanner: !!checked };
  applyBrandingData(patch);
  try {
    await saveBrandingConfig(patch);
    saveSessionCache();
    window.showToast(checked ? 'Đã bật ảnh bìa ở trang Học viên!' : 'Đã ẩn ảnh bìa ở trang Học viên!');
  } catch (err) {
    window.showToast('Lỗi lưu cài đặt ảnh bìa: ' + (err.message || err));
  }
};
