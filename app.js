// STRUKTURA DANYCH V3.5 Z PEŁNĄ OBSŁUGĄ ŁAWEK, TABLICY, OCEN, UWAG, FREKWENCJI I LOSOWANIA
const STORAGE_KEY = 'classDoboData_v3_5';
const PROFILE_KEY = 'classDoboActiveProfile';

let appData = {
  classes: [],
  activeClassId: null,
  activeStudentId: null,
  selectedAvatar: "1.jpg",
  viewMode: 'desks',
  attendanceMode: false
};

let activeProfileId = null;
let profiles = [];
let profileSaveTimer = null;
let pendingProfileSave = null;
let profileSaveQueue = Promise.resolve();

const GRADE_OPTIONS = ["1", "1+", "2-", "2", "2+", "3-", "3", "3+", "4-", "4", "4+", "5-", "5", "5+", "6-", "6"];

let draggedStudentId = null;
let selectedDeskForContext = null;
let pickedRandomStudentId = null;

// TABLICA ZMIENNE
let canvas, ctx, isDrawing = false, currentTool = 'pen', currentColor = '#000000', currentLineWidth = 5, startX = 0, startY = 0, snapshot = null;

document.addEventListener('DOMContentLoaded', () => {
  initAvatarPicker();
  initGradePicker();
  initWhiteboard();
  initContextMenu();
  setupEventListeners();
  setupTabSystem();
  initializeProfiles()
    .then(() => {
      renderClasses();
      renderActiveWorkspace();
    })
    .catch(error => {
      setProfileStatus(`Błąd połączenia z bazą: ${error.message}`, true);
      console.error('Nie udało się załadować profili:', error);
    });
});

function saveToLocalStorage() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
  if (!activeProfileId) return;

  pendingProfileSave = {
    profileId: activeProfileId,
    data: JSON.parse(JSON.stringify(appData))
  };
  setProfileStatus('Zapisywanie zmian...');
  clearTimeout(profileSaveTimer);
  profileSaveTimer = setTimeout(() => {
    profileSaveTimer = null;
    persistPendingProfileSave().catch(() => {});
  }, 400);
}

function setProfileStatus(message, isError = false) {
  const status = document.getElementById('profile-sync-status');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

async function profileApiRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers
    }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || `Żądanie nie powiodło się (${response.status})`);
  }
  return result;
}

function persistPendingProfileSave() {
  if (!pendingProfileSave) return profileSaveQueue;

  const save = pendingProfileSave;
  pendingProfileSave = null;
  profileSaveQueue = profileSaveQueue
    .catch(() => {})
    .then(() => profileApiRequest(`/api/profiles/${encodeURIComponent(save.profileId)}/data`, {
      method: 'PUT',
      body: JSON.stringify({ data: save.data })
    }))
    .then(() => {
      if (activeProfileId === save.profileId) setProfileStatus('Zapisano w Supabase.');
    })
    .catch(error => {
      if (activeProfileId === save.profileId) {
        setProfileStatus(`Błąd zapisu: ${error.message}`, true);
      }
      if (!pendingProfileSave) pendingProfileSave = save;
      console.error('Nie udało się zapisać profilu:', error);
      throw error;
    });
  return profileSaveQueue;
}

async function flushPendingProfileSave() {
  clearTimeout(profileSaveTimer);
  profileSaveTimer = null;
  await persistPendingProfileSave();
}

function hydrateProfileData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Dane profilu w Supabase mają nieprawidłowy format.');
  }
  if (data.classes !== undefined && !Array.isArray(data.classes)) {
    throw new Error('Lista klas w profilu ma nieprawidłowy format.');
  }

  const loaded = {
    classes: [],
    activeClassId: null,
    activeStudentId: null,
    selectedAvatar: '1.jpg',
    viewMode: 'desks',
    attendanceMode: false,
    ...data
  };
  if (!loaded.classes.some(classItem => classItem.id === loaded.activeClassId)) {
    loaded.activeClassId = null;
  }
  return loaded;
}

async function loadProfileData(profileId) {
  const result = await profileApiRequest(`/api/profiles/${encodeURIComponent(profileId)}/data`);
  return hydrateProfileData(result.data);
}

async function initializeProfiles() {
  profiles = await profileApiRequest('/api/profiles');
  const buttons = document.getElementById('profile-buttons');
  buttons.replaceChildren();

  if (!profiles.length) {
    setProfileStatus('Nie znaleziono profili w tabeli profiles.', true);
    return;
  }

  const preferredOrder = ['Igor', 'Hania'];
  profiles.sort((a, b) => {
    const aOrder = preferredOrder.indexOf(a.name);
    const bOrder = preferredOrder.indexOf(b.name);
    return (aOrder < 0 ? preferredOrder.length : aOrder)
      - (bOrder < 0 ? preferredOrder.length : bOrder)
      || a.name.localeCompare(b.name, 'pl');
  });
  profiles.forEach(profile => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'profile-button';
    button.textContent = profile.name;
    button.dataset.profileId = profile.id;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => switchProfile(profile));
    buttons.appendChild(button);
  });

  const savedId = localStorage.getItem(PROFILE_KEY);
  const selectedProfile = profiles.find(profile => profile.id === savedId)
    || profiles.find(profile => profile.name === 'Igor')
    || profiles[0];
  appData = await loadProfileData(selectedProfile.id);
  activeProfileId = selectedProfile.id;
  localStorage.setItem(PROFILE_KEY, activeProfileId);
  updateProfileButtons();
  setProfileStatus(`Profil: ${selectedProfile.name}`);
}

function updateProfileButtons() {
  document.querySelectorAll('.profile-button').forEach(button => {
    const isActive = button.dataset.profileId === activeProfileId;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

async function switchProfile(profile) {
  const previousProfileId = activeProfileId;
  const nextProfileId = profile.id;
  if (!nextProfileId || nextProfileId === previousProfileId) return;

  const layout = document.querySelector('.app-layout');
  layout.inert = true;
  setProfileStatus('Ładowanie profilu...');
  try {
    await flushPendingProfileSave();
    const nextData = await loadProfileData(nextProfileId);
    appData = nextData;
    activeProfileId = nextProfileId;
    localStorage.setItem(PROFILE_KEY, activeProfileId);
    renderClasses();
    renderActiveWorkspace();
    updateProfileButtons();
    setProfileStatus(`Profil: ${profile.name}`);
  } catch (error) {
    activeProfileId = previousProfileId;
    updateProfileButtons();
    setProfileStatus(`Nie udało się zmienić profilu: ${error.message}`, true);
    console.error('Nie udało się przełączyć profilu:', error);
  } finally {
    layout.inert = false;
  }
}

function openModal(id) { document.getElementById(id).classList.add('active'); }
function closeModal(id) { document.getElementById(id).classList.remove('active'); }

// --- SIATKA WYBORU AVATARÓW ---
function initAvatarPicker() {
  const container = document.getElementById('avatar-selector');
  container.innerHTML = '';
  for (let i = 1; i <= 10; i++) {
    const filename = `${i}.jpg`;
    const img = document.createElement('img');
    img.src = `avatars/${filename}`;
    img.className = `avatar-option ${i === 1 ? 'selected' : ''}`;
    img.onerror = () => { img.src = `https://api.dicebear.com/7.x/bottts/svg?seed=Dobo${i}`; };
    img.addEventListener('click', () => {
      document.querySelectorAll('.avatar-option').forEach(el => el.classList.remove('selected'));
      img.classList.add('selected');
      appData.selectedAvatar = filename;
    });
    container.appendChild(img);
  }
}

// --- SIATKA PRZYCISKÓW OCEN ---
function initGradePicker() {
  const picker = document.getElementById('grade-picker');
  picker.innerHTML = '';
  GRADE_OPTIONS.forEach(g => {
    const btn = document.createElement('button');
    btn.type = 'button'; 
    btn.className = 'btn-grade'; 
    btn.textContent = g;
    btn.addEventListener('click', () => addGradeToStudent(g));
    picker.appendChild(btn);
  });
}

// --- PRZEŁĄCZANIE ZAKŁADEK W PROFILU UCZNIA ---
function setupTabSystem() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      
      btn.classList.add('active');
      const targetId = btn.getAttribute('data-tab');
      document.getElementById(targetId).classList.add('active');
    });
  });
}

// --- LOGIKA MENU POD PRAWYM PRZYCISKIEM MYSZY (CONTEXT MENU) ---
function initContextMenu() {
  const menu = document.getElementById('desk-context-menu');

  window.addEventListener('click', () => menu.classList.remove('active'));

  document.getElementById('ctx-delete-desk').addEventListener('click', () => {
    if (!selectedDeskForContext) return;
    const currentClass = getActiveClass();
    if (currentClass) {
      currentClass.desks = currentClass.desks.filter(d => d.id !== selectedDeskForContext.id);
      saveToLocalStorage();
      renderActiveWorkspace();
    }
  });

  document.getElementById('ctx-swap-students').addEventListener('click', () => {
    if (!selectedDeskForContext) return;
    const temp = selectedDeskForContext.leftStudentId;
    selectedDeskForContext.leftStudentId = selectedDeskForContext.rightStudentId;
    selectedDeskForContext.rightStudentId = temp;
    saveToLocalStorage();
    renderActiveWorkspace();
  });

  document.getElementById('ctx-clear-desk').addEventListener('click', () => {
    if (!selectedDeskForContext) return;
    selectedDeskForContext.leftStudentId = null;
    selectedDeskForContext.rightStudentId = null;
    saveToLocalStorage();
    renderActiveWorkspace();
  });
}

function showDeskContextMenu(e, desk) {
  e.preventDefault();
  selectedDeskForContext = desk;
  const menu = document.getElementById('desk-context-menu');
  menu.style.left = `${e.clientX}px`;
  menu.style.top = `${e.clientY}px`;
  menu.classList.add('active');
}

// --- PODPIĘCIE WSZYSTKICH FORMULARZY I PRZYCISKÓW ---
function setupEventListeners() {
  document.getElementById('btn-open-class-modal').addEventListener('click', () => openModal('modal-class'));
  document.getElementById('btn-open-student-modal').addEventListener('click', () => openModal('modal-student'));

  // Przycisk Frekwencja
  const btnAttendance = document.getElementById('btn-attendance');
  btnAttendance.addEventListener('click', () => {
    appData.attendanceMode = !appData.attendanceMode;
    if (appData.attendanceMode) {
      btnAttendance.classList.add('active-mode');
      btnAttendance.innerHTML = '📋 Tryb Frekwencji (WŁĄCZONY)';
    } else {
      btnAttendance.classList.remove('active-mode');
      btnAttendance.innerHTML = '📋 Frekwencja';
    }
    renderActiveWorkspace();
  });

  // Przycisk Wylosuj Ucznia
  document.getElementById('btn-random-student').addEventListener('click', spinRandomStudent);
  document.getElementById('btn-spin-again').addEventListener('click', spinRandomStudent);
  
  document.getElementById('btn-open-random-profile').addEventListener('click', () => {
    if (!pickedRandomStudentId) return;
    closeModal('modal-random-student');
    const student = getActiveClass()?.students.find(s => s.id === pickedRandomStudentId);
    if (student) {
      appData.activeStudentId = student.id;
      renderStudentModal(student);
      openModal('modal-student-details');
    }
  });

  // Przycisk Usuń Ucznia (wewnątrz okna profilu)
  document.getElementById('btn-delete-student').addEventListener('click', () => {
    const student = getActiveStudent();
    const currentClass = getActiveClass();
    if (!student || !currentClass) return;

    if (confirm(`Czy na pewno chcesz usunąć ucznia ${student.firstname} ${student.lastname}?`)) {
      currentClass.students = currentClass.students.filter(s => s.id !== student.id);
      
      currentClass.desks.forEach(d => {
        if (d.leftStudentId === student.id) d.leftStudentId = null;
        if (d.rightStudentId === student.id) d.rightStudentId = null;
      });

      saveToLocalStorage();
      closeModal('modal-student-details');
      renderActiveWorkspace();
    }
  });

  // Przycisk "Postaw ławkę"
  document.getElementById('btn-add-desk').addEventListener('click', () => {
    const currentClass = getActiveClass();
    if (!currentClass) return;
    if (!currentClass.desks) currentClass.desks = [];

    currentClass.desks.push({
      id: Date.now().toString(),
      leftStudentId: null,
      rightStudentId: null
    });

    saveToLocalStorage();
    renderActiveWorkspace();
  });

  // Przełączanie widoków (Sala 2D / Lista)
  const btnDesks = document.getElementById('view-mode-desks');
  const btnGrid = document.getElementById('view-mode-grid');

  btnDesks.addEventListener('click', () => {
    appData.viewMode = 'desks';
    btnDesks.classList.add('active'); btnGrid.classList.remove('active');
    saveToLocalStorage(); renderActiveWorkspace();
  });

  btnGrid.addEventListener('click', () => {
    appData.viewMode = 'grid';
    btnGrid.classList.add('active'); btnDesks.classList.remove('active');
    saveToLocalStorage(); renderActiveWorkspace();
  });

  // Tworzenie nowej klasy
  document.getElementById('form-add-class').addEventListener('submit', (e) => {
    e.preventDefault();
    const grade = document.getElementById('class-grade').value;
    const name = document.getElementById('class-name').value.trim();
    if (!grade || !name) return;

    const newClass = {
      id: Date.now().toString(),
      grade: grade,
      name: name,
      students: [],
      desks: [
        { id: 'd1', leftStudentId: null, rightStudentId: null },
        { id: 'd2', leftStudentId: null, rightStudentId: null },
        { id: 'd3', leftStudentId: null, rightStudentId: null }
      ]
    };

    appData.classes.push(newClass);
    appData.activeClassId = newClass.id;
    saveToLocalStorage();
    closeModal('modal-class');
    renderClasses();
    renderActiveWorkspace();
  });

  // Dodawanie ucznia
  document.getElementById('form-add-student').addEventListener('submit', (e) => {
    e.preventDefault();
    const firstname = document.getElementById('student-firstname').value.trim();
    const lastname = document.getElementById('student-lastname').value.trim();
    const currentClass = getActiveClass();

    if (!firstname || !lastname || !currentClass) return;

    currentClass.students.push({
      id: Date.now().toString(),
      firstname: firstname,
      lastname: lastname,
      avatar: appData.selectedAvatar,
      grades: [],
      remarks: [],
      attendance: null
    });

    saveToLocalStorage();
    closeModal('modal-student');
    renderActiveWorkspace();
  });

  // Dodawanie uwagi ucznia
  document.getElementById('form-add-remark').addEventListener('submit', (e) => {
    e.preventDefault();
    const student = getActiveStudent();
    if (!student) return;

    const type = document.querySelector('input[name="remarkType"]:checked').value;
    const text = document.getElementById('remark-text').value.trim();
    if (!text) return;

    if (!student.remarks) student.remarks = [];
    student.remarks.push({
      id: Date.now().toString(),
      type: type,
      text: text,
      date: new Date().toLocaleDateString('pl-PL')
    });

    document.getElementById('remark-text').value = '';
    saveToLocalStorage();
    renderStudentModal(student);
  });
}

function getActiveClass() {
  return appData.classes.find(c => c.id === appData.activeClassId);
}

function getActiveStudent() {
  const currentClass = getActiveClass();
  return currentClass ? currentClass.students.find(s => s.id === appData.activeStudentId) : null;
}

// --- LOGIKA PRZEŁĄCZANIA FREKWENCJI (CYKL: Obecny -> Spóźniony -> Nieobecny -> Usprawiedliwiony) ---
function cycleStudentAttendance(student) {
  if (!student.attendance || student.attendance === 'excused') {
    student.attendance = 'present'; // 🟢 Zielona
  } else if (student.attendance === 'present') {
    student.attendance = 'late';    // 🟡 Spóźnienie
  } else if (student.attendance === 'late') {
    student.attendance = 'absent';  // 🔴 Nieobecność
  } else if (student.attendance === 'absent') {
    student.attendance = 'excused'; // 🔵 Usprawiedliwiona
  }
  saveToLocalStorage();
  renderActiveWorkspace();
}

function getAttendanceLabel(status) {
  switch (status) {
    case 'present': return 'Obecność (Zielony)';
    case 'late': return 'Spóźnienie (Żółty)';
    case 'absent': return 'Nieobecność (Czerwony)';
    case 'excused': return 'Usprawiedliwiony (Niebieski)';
    default: return 'Brak statusu';
  }
}

// --- ANIMOWANE LOSOWANIE UCZNIA ---
function spinRandomStudent() {
  const currentClass = getActiveClass();
  if (!currentClass || currentClass.students.length === 0) {
    alert("Brak uczniów w tej klasie do wylosowania!");
    return;
  }

  openModal('modal-random-student');
  
  const displayAvatar = document.getElementById('random-avatar');
  const displayName = document.getElementById('random-name');
  const displayStatus = document.getElementById('random-status');
  const openBtn = document.getElementById('btn-open-random-profile');

  openBtn.style.display = 'none';
  displayAvatar.classList.remove('winner');
  displayAvatar.classList.add('spinning');
  displayStatus.textContent = "Losowanie w toku...";

  const students = currentClass.students;
  let counter = 0;
  const totalSteps = 25 + Math.floor(Math.random() * 10);
  let delay = 50;

  function step() {
    counter++;
    const randomIndex = Math.floor(Math.random() * students.length);
    const candidate = students[randomIndex];

    displayName.textContent = `${candidate.firstname} ${candidate.lastname}`;
    displayAvatar.src = `avatars/${candidate.avatar}`;
    displayAvatar.onerror = () => {
      displayAvatar.src = `https://api.dicebear.com/7.x/bottts/svg?seed=${candidate.firstname}`;
    };

    if (counter < totalSteps) {
      delay += 8;
      setTimeout(step, delay);
    } else {
      pickedRandomStudentId = candidate.id;
      displayAvatar.classList.remove('spinning');
      displayAvatar.classList.add('winner');
      displayName.textContent = `🎉 ${candidate.firstname} ${candidate.lastname}!`;
      displayStatus.textContent = "Wylosowany uczeń do odpowiedzi!";
      openBtn.style.display = 'inline-flex';
    }
  }

  step();
}

// --- RENDEROWANIE GŁÓWNEGO OBSZARU SALI ---
function renderActiveWorkspace() {
  const currentClass = getActiveClass();
  const header = document.getElementById('active-class-header');
  const actions = document.getElementById('workspace-actions');
  const container = document.getElementById('students-container');
  const desksWorkspace = document.getElementById('desks-workspace');
  const cardsWorkspace = document.getElementById('cards-workspace');

  if (!currentClass) {
    header.innerHTML = `<h2>Wybierz lub stwórz klasę</h2><p>Kliknij klasę z menu po lewej stronie.</p>`;
    actions.style.display = 'none';
    container.style.display = 'none';
    return;
  }

  if (!currentClass.desks) currentClass.desks = [];

  header.innerHTML = `
    <h2>${currentClass.name} (Klasa ${currentClass.grade})</h2>
    <p>Liczba uczniów: <strong>${currentClass.students.length}</strong> | Liczba ławek: <strong>${currentClass.desks.length}</strong></p>
  `;

  actions.style.display = 'flex';
  container.style.display = 'block';

  if (appData.viewMode === 'desks') {
    desksWorkspace.style.display = 'flex';
    cardsWorkspace.style.display = 'none';
    render2DClassroom(currentClass);
  } else {
    desksWorkspace.style.display = 'none';
    cardsWorkspace.style.display = 'grid';
    renderCardsView(currentClass);
  }
}

// --- SALA LEKCYJNA 2D (ŁAWKI KWADRATOWE) ---
function render2DClassroom(currentClass) {
  const grid2d = document.getElementById('desks-grid-2d');
  const unassignedList = document.getElementById('unassigned-list');
  const unassignedCount = document.getElementById('unassigned-count');

  grid2d.innerHTML = '';
  unassignedList.innerHTML = '';

  const assignedStudentIds = new Set();
  currentClass.desks.forEach(d => {
    if (d.leftStudentId) assignedStudentIds.add(d.leftStudentId);
    if (d.rightStudentId) assignedStudentIds.add(d.rightStudentId);
  });

  const unassignedStudents = currentClass.students.filter(s => !assignedStudentIds.has(s.id));
  unassignedCount.textContent = unassignedStudents.length;

  // Renderowanie Poczekalni Nieprzypisanych
  unassignedStudents.forEach(student => {
    const card = document.createElement('div');
    card.className = 'unassigned-card';
    card.draggable = true;

    let dotHtml = '';
    if (student.attendance) {
      dotHtml = `<div class="attendance-dot ${student.attendance}" title="Frekwencja: ${getAttendanceLabel(student.attendance)}"></div>`;
    }

    card.innerHTML = `
      <div style="position:relative;">
        ${dotHtml}
        <img src="avatars/${student.avatar}" class="unassigned-avatar" onerror="this.src='https://api.dicebear.com/7.x/bottts/svg?seed=${student.firstname}'">
      </div>
      <span class="unassigned-name">${student.firstname} ${student.lastname}</span>
    `;

    card.addEventListener('dragstart', () => { draggedStudentId = student.id; });
    card.addEventListener('click', () => {
      if (appData.attendanceMode) {
        cycleStudentAttendance(student);
      } else {
        appData.activeStudentId = student.id;
        renderStudentModal(student);
        openModal('modal-student-details');
      }
    });

    unassignedList.appendChild(card);
  });

  // Renderowanie Ławek 2D
  currentClass.desks.forEach((desk, index) => {
    const deskBox = document.createElement('div');
    deskBox.className = 'desk-2d-box';

    deskBox.addEventListener('contextmenu', (e) => showDeskContextMenu(e, desk));

    const numTag = document.createElement('div');
    numTag.className = 'desk-number-tag';
    numTag.textContent = `Ławka ${index + 1}`;
    deskBox.appendChild(numTag);

    const leftSlot = createSeatSlot(desk, 'left', currentClass);
    const rightSlot = createSeatSlot(desk, 'right', currentClass);

    deskBox.appendChild(leftSlot);
    deskBox.appendChild(rightSlot);

    grid2d.appendChild(deskBox);
  });
}

function createSeatSlot(desk, position, currentClass) {
  const slot = document.createElement('div');
  slot.className = 'seat-slot';

  const studentId = position === 'left' ? desk.leftStudentId : desk.rightStudentId;
  const student = currentClass.students.find(s => s.id === studentId);

  if (student) {
    slot.classList.add('occupied');
    slot.draggable = true;

    let attendanceBadge = '';
    if (student.attendance) {
      attendanceBadge = `<div class="attendance-dot ${student.attendance}" title="Frekwencja: ${getAttendanceLabel(student.attendance)}"></div>`;
    } else if (appData.attendanceMode) {
      attendanceBadge = `<div class="attendance-dot" style="background:#cbd5e1" title="Kliknij, aby zaznaczyć"></div>`;
    }

    slot.innerHTML = `
      ${attendanceBadge}
      <img src="avatars/${student.avatar}" class="seat-avatar-img" onerror="this.src='https://api.dicebear.com/7.x/bottts/svg?seed=${student.firstname}'">
      <div class="seat-student-label">${student.firstname}</div>
    `;

    slot.addEventListener('dragstart', () => { draggedStudentId = student.id; });
    slot.addEventListener('click', (e) => {
      e.stopPropagation();
      if (appData.attendanceMode) {
        cycleStudentAttendance(student);
      } else {
        appData.activeStudentId = student.id;
        renderStudentModal(student);
        openModal('modal-student-details');
      }
    });

    const dotEl = slot.querySelector('.attendance-dot');
    if (dotEl) {
      dotEl.addEventListener('click', (e) => {
        e.stopPropagation();
        cycleStudentAttendance(student);
      });
    }
  } else {
    slot.innerHTML = `<span class="empty-seat-icon">+</span>`;
  }

  slot.addEventListener('dragover', (e) => { e.preventDefault(); slot.classList.add('drag-over'); });
  slot.addEventListener('dragleave', () => slot.classList.remove('drag-over'));
  slot.addEventListener('drop', (e) => {
    e.preventDefault();
    slot.classList.remove('drag-over');

    if (!draggedStudentId) return;

    currentClass.desks.forEach(d => {
      if (d.leftStudentId === draggedStudentId) d.leftStudentId = null;
      if (d.rightStudentId === draggedStudentId) d.rightStudentId = null;
    });

    if (position === 'left') desk.leftStudentId = draggedStudentId;
    else desk.rightStudentId = draggedStudentId;

    draggedStudentId = null;
    saveToLocalStorage();
    renderActiveWorkspace();
  });

  return slot;
}

// --- WIDOK KAFELKOWY LISTY UCZNIÓW ---
function renderCardsView(currentClass) {
  const container = document.getElementById('cards-workspace');
  container.innerHTML = '';
  currentClass.students.forEach(student => {
    const avg = calculateAverage(student.grades);
    const card = document.createElement('div');
    card.className = 'student-card';
    card.style.position = 'relative';

    let attendanceBadge = '';
    if (student.attendance) {
      attendanceBadge = `<div class="attendance-dot ${student.attendance}" title="Frekwencja: ${getAttendanceLabel(student.attendance)}"></div>`;
    } else if (appData.attendanceMode) {
      attendanceBadge = `<div class="attendance-dot" style="background:#cbd5e1" title="Kliknij, aby zaznaczyć"></div>`;
    }

    card.innerHTML = `
      ${attendanceBadge}
      <img src="avatars/${student.avatar}" class="student-avatar" onerror="this.src='https://api.dicebear.com/7.x/bottts/svg?seed=${student.firstname}'">
      <div class="student-name">${student.firstname} ${student.lastname}</div>
      <span class="badge-avg">Średnia: ${avg}</span>
    `;

    card.addEventListener('click', () => {
      if (appData.attendanceMode) {
        cycleStudentAttendance(student);
      } else {
        appData.activeStudentId = student.id;
        renderStudentModal(student);
        openModal('modal-student-details');
      }
    });

    const dotEl = card.querySelector('.attendance-dot');
    if (dotEl) {
      dotEl.addEventListener('click', (e) => {
        e.stopPropagation();
        cycleStudentAttendance(student);
      });
    }

    container.appendChild(card);
  });
}

// --- OKNO PROFILU UCZNIA (OCENY, UWAGI, HISTORIA) ---
function renderStudentModal(student) {
  document.getElementById('detail-student-name').textContent = `${student.firstname} ${student.lastname}`;
  const avatarImg = document.getElementById('detail-student-avatar');
  avatarImg.src = `avatars/${student.avatar}`;
  avatarImg.onerror = () => { avatarImg.src = `https://api.dicebear.com/7.x/bottts/svg?seed=${student.firstname}`; };

  const avg = calculateAverage(student.grades);
  const attText = student.attendance ? ` | Status: ${getAttendanceLabel(student.attendance)}` : '';
  document.getElementById('detail-student-avg').textContent = `Średnia: ${avg}${attText}`;

  renderHistoryList(student);
}

function addGradeToStudent(value) {
  const student = getActiveStudent();
  if (!student) return;

  const descInput = document.getElementById('grade-description');
  const desc = descInput.value.trim() || 'Ocena';

  if (!student.grades) student.grades = [];
  student.grades.push({
    id: Date.now().toString(),
    value: value,
    description: desc,
    date: new Date().toLocaleDateString('pl-PL')
  });

  descInput.value = '';
  saveToLocalStorage();
  renderStudentModal(student);
  renderActiveWorkspace();
}

function calculateAverage(grades) {
  if (!grades || grades.length === 0) return '-';
  const gradeMap = {
    '1': 1, '1+': 1.5, '2-': 1.75, '2': 2, '2+': 2.5,
    '3-': 2.75, '3': 3, '3+': 3.5, '4-': 3.75, '4': 4,
    '4+': 4.5, '5-': 4.75, '5': 5, '5+': 5.5, '6-': 5.75, '6': 6
  };
  let sum = 0, count = 0;
  grades.forEach(g => {
    const val = gradeMap[g.value];
    if (val) { sum += val; count++; }
  });
  return count > 0 ? (sum / count).toFixed(2) : '-';
}

function renderHistoryList(student) {
  const list = document.getElementById('history-list');
  list.innerHTML = '';

  const gradesList = (student.grades || []).map(g => ({ ...g, entryType: 'grade' }));
  const remarksList = (student.remarks || []).map(r => ({ ...r, entryType: 'remark' }));

  const history = [...gradesList, ...remarksList].sort((a, b) => b.id - a.id);

  if (history.length === 0) {
    list.innerHTML = '<p class="help-text" style="text-align: center; padding: 20px;">Brak wpisanych ocen i uwag.</p>';
    return;
  }

  history.forEach(item => {
    const el = document.createElement('div');
    el.className = 'history-item';

    if (item.entryType === 'grade') {
      el.innerHTML = `
        <div class="history-item-left">
          <div class="history-badge grade-bg">${item.value}</div>
          <div class="history-details">
            <p>${item.description}</p>
            <span>Data: ${item.date}</span>
          </div>
        </div>
        <button class="btn-delete-entry" title="Usuń wpis">&times;</button>
      `;
    } else {
      const typeClass = item.type === 'positive' ? 'remark-positive' : (item.type === 'negative' ? 'remark-negative' : 'remark-neutral');
      const typeIcon = item.type === 'positive' ? '👍' : (item.type === 'negative' ? '👎' : '💬');
      el.innerHTML = `
        <div class="history-item-left">
          <div class="history-badge ${typeClass}">${typeIcon}</div>
          <div class="history-details">
            <p>${item.text}</p>
            <span>Uwaga (${item.date})</span>
          </div>
        </div>
        <button class="btn-delete-entry" title="Usuń wpis">&times;</button>
      `;
    }

    el.querySelector('.btn-delete-entry').addEventListener('click', () => {
      deleteHistoryEntry(student, item.id, item.entryType);
    });

    list.appendChild(el);
  });
}

function deleteHistoryEntry(student, id, entryType) {
  if (entryType === 'grade') {
    student.grades = student.grades.filter(g => g.id !== id);
  } else {
    student.remarks = student.remarks.filter(r => r.id !== id);
  }
  saveToLocalStorage();
  renderStudentModal(student);
  renderActiveWorkspace();
}

function renderClasses() {
  const list = document.getElementById('class-list');
  list.innerHTML = '';
  appData.classes.forEach(c => {
    const li = document.createElement('li');
    li.className = `class-item ${c.id === appData.activeClassId ? 'active' : ''}`;
    li.innerHTML = `<span>${c.name}</span><span class="class-badge">Klasa ${c.grade}</span>`;
    li.addEventListener('click', () => {
      appData.activeClassId = c.id;
      saveToLocalStorage();
      renderClasses();
      renderActiveWorkspace();
    });
    list.appendChild(li);
  });
}

// --- PEŁNA TABLICA INTERAKTYWNA ---
function initWhiteboard() {
  canvas = document.getElementById('whiteboard-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  document.querySelectorAll('.tool-group .island-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tool-group .island-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const id = btn.id;
      if (id === 'tool-pen') currentTool = 'pen';
      if (id === 'tool-line') currentTool = 'line';
      if (id === 'tool-rect') currentTool = 'rect';
      if (id === 'tool-circle') currentTool = 'circle';
      if (id === 'tool-eraser') currentTool = 'eraser';
    });
  });

  document.querySelectorAll('.color-dot').forEach(dot => {
    dot.addEventListener('click', () => {
      document.querySelectorAll('.color-dot').forEach(d => d.classList.remove('active'));
      dot.classList.add('active');
      currentColor = dot.getAttribute('data-color');
      document.getElementById('picker-color-native').value = currentColor;
      document.getElementById('picker-color-hex').value = currentColor;
    });
  });

  const nativePicker = document.getElementById('picker-color-native');
  const hexInput = document.getElementById('picker-color-hex');

  nativePicker.addEventListener('input', (e) => {
    currentColor = e.target.value;
    hexInput.value = currentColor;
  });

  hexInput.addEventListener('input', (e) => {
    if (/^#[0-9A-F]{6}$/i.test(e.target.value)) {
      currentColor = e.target.value;
      nativePicker.value = currentColor;
    }
  });

  document.getElementById('brush-size').addEventListener('input', (e) => {
    currentLineWidth = parseInt(e.target.value);
  });

  canvas.addEventListener('mousedown', (e) => {
    isDrawing = true; 
    startX = e.clientX; 
    startY = e.clientY;
    ctx.beginPath(); 
    ctx.moveTo(startX, startY);
    ctx.strokeStyle = currentTool === 'eraser' ? '#ffffff' : currentColor;
    ctx.fillStyle = currentColor;
    ctx.lineWidth = currentLineWidth; 
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
  });

  canvas.addEventListener('mousemove', (e) => {
    if (!isDrawing) return;
    if (currentTool === 'pen' || currentTool === 'eraser') {
      ctx.lineTo(e.clientX, e.clientY); 
      ctx.stroke();
    } else {
      ctx.putImageData(snapshot, 0, 0); 
      ctx.beginPath();
      if (currentTool === 'line') { 
        ctx.moveTo(startX, startY); 
        ctx.lineTo(e.clientX, e.clientY); 
      } else if (currentTool === 'rect') { 
        ctx.strokeRect(startX, startY, e.clientX - startX, e.clientY - startY); 
      } else if (currentTool === 'circle') {
        const r = Math.sqrt(Math.pow(e.clientX - startX, 2) + Math.pow(e.clientY - startY, 2));
        ctx.arc(startX, startY, r, 0, 2 * Math.PI);
      }
      ctx.stroke();
    }
  });

  canvas.addEventListener('mouseup', () => isDrawing = false);

  document.getElementById('btn-clear-board').addEventListener('click', () => { 
    ctx.fillStyle = '#ffffff'; 
    ctx.fillRect(0, 0, canvas.width, canvas.height); 
  });
  
  document.getElementById('btn-open-tablica').addEventListener('click', () => { 
    document.getElementById('whiteboard-overlay').classList.add('active'); 
    resizeCanvas(); 
  });
  
  document.getElementById('btn-close-board').addEventListener('click', () => {
    document.getElementById('whiteboard-overlay').classList.remove('active');
  });

  window.addEventListener('keydown', (e) => { 
    if (e.key === 'Escape') document.getElementById('whiteboard-overlay').classList.remove('active'); 
  });
}

function resizeCanvas() { 
  if (canvas) { 
    canvas.width = window.innerWidth; 
    canvas.height = window.innerHeight; 
    ctx.fillStyle = '#ffffff'; 
    ctx.fillRect(0, 0, canvas.width, canvas.height); 
  } 
}