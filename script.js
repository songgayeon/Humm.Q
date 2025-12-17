const $ = (sel) => document.querySelector(sel);

const stage = $("#stage");
const hotCamera = $("#hotCamera");
const hotHome = $("#hotHome");
const hotTrash = $("#hotTrash");
const hotPlay = $("#hotPlay");

const fileInput = $("#fileInput");
const photo = $("#photo");
const photoImg = $("#photoImg");
const notes = $("#notes");
const hint = $("#hint");

let currentSong = null;
let photoUrl = null;
let isAttached = false;
let dragBound = false;
let loadSeq = 0;
let pendingPlay = false;

const player = new MelodyPlayer();

// 상태별 좌표(스샷 기준, stage 크기에 비례)
const POS = {
  // frame2: 상단 사진 박스 위치
  start: { x: 0.655, y: 0.115 },
  // frame3: 지그재그 후 하단 우측 위치
  end: { x: 0.725, y: 0.515 },
  // frame4: 캐릭터 배 위(정중앙)
  // (기존보다 살짝 오른쪽/아래로 보정해서 캐릭터 몸통 '가운데'에 위치)
  attach: { x: 0.235, y: 0.605 },
};

// 캐릭터 드롭 판정 영역(대략)
const DROP_ZONE = {
  x: 0.02,
  y: 0.15,
  w: 0.44,
  h: 0.80,
};

hotCamera.addEventListener("click", () => fileInput.click());
hotHome.addEventListener("click", () => resetAll());
hotPlay.addEventListener("click", () => togglePlayback());

// 휴지통은 드롭 용도라 클릭은 비워둠
hotTrash.addEventListener("click", () => {});
hotTrash.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") e.preventDefault();
});

fileInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  loadPhoto(file);
  fileInput.value = "";
});

attachAutoplayUnlock();
resetAll();

function setState(n) {
  stage.dataset.state = String(n);

  // 핫스팟 노출을 이미지(프레임)와 맞추기
  const s = String(n);
  hotCamera.classList.toggle("is-hidden", s !== "1");
  hotHome.classList.toggle("is-hidden", s === "1");
  hotTrash.classList.toggle("is-hidden", s === "1" || s === "5");
  hotPlay.classList.toggle("is-hidden", s !== "5");
}

function resetAll() {
  stopPlayback();
  clearNotes();

  isAttached = false;
  currentSong = null;

  if (photoUrl) {
    URL.revokeObjectURL(photoUrl);
    photoUrl = null;
  }

  hidePhoto();
  setState(1);
  stage.classList.remove("dance");

  hint.textContent = "카메라 버튼을 눌러 사진을 업로드하세요.";
}

function loadPhoto(file) {
  stopPlayback();
  clearNotes();
  isAttached = false;
  pendingPlay = false;

  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = URL.createObjectURL(file);
  photoImg.src = photoUrl;

  currentSong = null;
  const mySeq = (loadSeq += 1);
  pickSongForFile(file)
    .then((song) => {
      if (mySeq !== loadSeq) return;
      currentSong = song;
      // 프레임5까지 이미 도착했고 자동재생 대기 중이면 바로 재생
      if (pendingPlay && isAttached && stage.dataset.state === "5" && !player.isPlaying()) {
        startPlayback();
      }
    })
    .catch(() => {
      // 분석 실패 시에도 최소 1곡은 재생되게 폴백
      if (mySeq !== loadSeq) return;
      currentSong = SONG_LIBRARY.bright[0];
    });

  setState(2);
  showPhoto();
  placePhotoByRatio(POS.start);

  hint.textContent = "사진 박스를 캐릭터에게 드래그해서 올려보세요.";

  // frame3처럼 지그재그로 내려오기
  window.setTimeout(() => {
    setState(3);
    animateZigZagDrop(photo).then(() => {
      enablePointerDrag(photo);
    });
  }, 220);
}

function showPhoto() {
  photo.classList.remove("is-hidden");
}

function hidePhoto() {
  photo.classList.add("is-hidden");
  photo.classList.remove("dragging");
}

function placePhotoByRatio(pos) {
  const stageRect = stage.getBoundingClientRect();
  const w = photo.offsetWidth;
  const h = photo.offsetHeight;

  const x = pos.x * stageRect.width - w / 2;
  const y = pos.y * stageRect.height - h / 2;

  photo.style.left = `${x}px`;
  photo.style.top = `${y}px`;
}

function animateZigZagDrop(el) {
  const stageRect = stage.getBoundingClientRect();

  const startRect = el.getBoundingClientRect();
  const startX = startRect.left - stageRect.left;
  const startY = startRect.top - stageRect.top;

  const endX = POS.end.x * stageRect.width - el.offsetWidth / 2;
  const endY = POS.end.y * stageRect.height - el.offsetHeight / 2;

  const midX1 = startX + 60;
  const midY1 = startY + 120;
  const midX2 = startX - 40;
  const midY2 = startY + 240;

  const keyframes = [
    { transform: "translate(0px, 0px)", offset: 0 },
    { transform: `translate(${midX1 - startX}px, ${midY1 - startY}px)`, offset: 0.35 },
    { transform: `translate(${midX2 - startX}px, ${midY2 - startY}px)`, offset: 0.65 },
    { transform: `translate(${endX - startX}px, ${endY - startY}px)`, offset: 1 },
  ];

  const anim = el.animate(keyframes, {
    duration: 920,
    easing: "cubic-bezier(.2,.8,.2,1)",
    fill: "forwards",
  });

  return anim.finished
    .catch(() => {})
    .then(() => {
      const rect = el.getBoundingClientRect();
      const x = rect.left - stageRect.left;
      const y = rect.top - stageRect.top;
      el.getAnimations().forEach((a) => a.cancel());
      el.style.transform = "none";
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    });
}

function enablePointerDrag(el) {
  if (dragBound) return;
  dragBound = true;
  let dragging = false;
  let offsetX = 0;
  let offsetY = 0;

  const onPointerDown = (e) => {
    if (photo.classList.contains("is-hidden")) return;
    dragging = true;
    el.setPointerCapture(e.pointerId);

    const rect = el.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;

    el.classList.add("dragging");
  };

  const onPointerMove = (e) => {
    if (!dragging) return;
    movePhotoToPointer(el, e.clientX, e.clientY, offsetX, offsetY);
  };

  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;

    el.classList.remove("dragging");

    const dropOnTrash = intersectsPoint(e.clientX, e.clientY, hotTrash) && !hotTrash.classList.contains("is-hidden");
    const dropOnCharacter = isInDropZone(e.clientX, e.clientY);

    if (dropOnTrash) {
      deletePhoto();
      return;
    }

    if (dropOnCharacter) {
      attachToCharacter();
      return;
    }
  };

  el.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
}

function movePhotoToPointer(el, clientX, clientY, offX, offY) {
  const stageRect = stage.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;

  let x = clientX - stageRect.left - offX;
  let y = clientY - stageRect.top - offY;

  x = clamp(x, 0, stageRect.width - w);
  y = clamp(y, 0, stageRect.height - h);

  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

function isInDropZone(clientX, clientY) {
  const r = stage.getBoundingClientRect();
  const z = {
    left: r.left + DROP_ZONE.x * r.width,
    top: r.top + DROP_ZONE.y * r.height,
    right: r.left + (DROP_ZONE.x + DROP_ZONE.w) * r.width,
    bottom: r.top + (DROP_ZONE.y + DROP_ZONE.h) * r.height,
  };
  return clientX >= z.left && clientX <= z.right && clientY >= z.top && clientY <= z.bottom;
}

function attachToCharacter() {
  if (photo.classList.contains("is-hidden")) return;

  isAttached = true;

  // frame4로 전환 + 사진을 캐릭터 배 위치로 스냅
  setState(4);
  placePhotoByRatio(POS.attach);

  hint.textContent = "좋아요! 곧 음악이 재생돼요.";

  // 잠시 후 frame5(노래/춤)
  window.setTimeout(() => {
    // 스샷(frame5)에는 박스가 안 보이므로 숨김
    hidePhoto();
    setState(5);

    showNotes();
    pendingPlay = true;
    startPlayback();
  }, 520);
}

function deletePhoto() {
  stopPlayback();
  clearNotes();

  isAttached = false;

  hidePhoto();
  setState(2);

  hint.textContent = "사진이 삭제됐어요. 다시 업로드해보세요.";
}

function showNotes() {
  notes.classList.remove("is-hidden");
  notes.innerHTML = "";

  const glyphs = ["♫", "♪", "♬", "♩"];
  for (let i = 0; i < 4; i += 1) {
    const s = document.createElement("span");
    s.className = "note";
    s.textContent = glyphs[i % glyphs.length];
    notes.appendChild(s);
  }
}

function clearNotes() {
  notes.classList.add("is-hidden");
  notes.innerHTML = "";
}

function togglePlayback() {
  if (!isAttached) return;
  if (!player.isPlaying()) {
    startPlayback();
  } else {
    stopPlayback();
  }
}

function startPlayback() {
  if (!currentSong) return; // 곡 준비 전이면 대기

  // 춤은 프레임5에서만
  if (stage.dataset.state === "5") {
    player.play(currentSong);
    stage.classList.add("dance");
    if (notes.classList.contains("is-hidden")) showNotes();
  }
}

function stopPlayback() {
  player.pause();
  stage.classList.remove("dance");
  clearNotes();
  pendingPlay = false;
}

// --- 사진 분위기(무드) 기반 곡 선택 ---
// 무드별로 여러 멜로디를 준비해두고, 사진 분석(밝기/채도) 결과로 분류해서 선택한다.
const SONG_LIBRARY = {
  bright: [
    {
      name: "Sunny",
      bpm: 124,
      notes: [
        [523.25, 0.18],
        [659.25, 0.18],
        [783.99, 0.18],
        [659.25, 0.18],
        [698.46, 0.22],
        [587.33, 0.22],
        [523.25, 0.26],
        [0, 0.10],
      ],
    },
    {
      name: "Sparkle",
      bpm: 132,
      notes: [
        [659.25, 0.16],
        [783.99, 0.16],
        [987.77, 0.18],
        [783.99, 0.16],
        [880.0, 0.22],
        [739.99, 0.22],
        [659.25, 0.24],
        [0, 0.10],
      ],
    },
    {
      name: "Skip",
      bpm: 120,
      notes: [
        [523.25, 0.14],
        [587.33, 0.14],
        [659.25, 0.14],
        [783.99, 0.20],
        [659.25, 0.14],
        [587.33, 0.14],
        [523.25, 0.22],
        [0, 0.10],
      ],
    },
  ],
  calm: [
    {
      name: "Cozy",
      bpm: 92,
      notes: [
        [392.0, 0.30],
        [440.0, 0.30],
        [523.25, 0.38],
        [440.0, 0.30],
        [349.23, 0.42],
        [392.0, 0.42],
        [0, 0.12],
      ],
    },
    {
      name: "Breeze",
      bpm: 86,
      notes: [
        [329.63, 0.34],
        [392.0, 0.34],
        [440.0, 0.40],
        [392.0, 0.34],
        [293.66, 0.44],
        [329.63, 0.44],
        [0, 0.12],
      ],
    },
    {
      name: "Warm Tea",
      bpm: 90,
      notes: [
        [261.63, 0.34],
        [329.63, 0.34],
        [392.0, 0.42],
        [329.63, 0.34],
        [293.66, 0.42],
        [261.63, 0.50],
        [0, 0.12],
      ],
    },
  ],
  dark: [
    {
      name: "Noir",
      bpm: 104,
      notes: [
        [392.0, 0.24],
        [369.99, 0.24],
        [349.23, 0.24],
        [329.63, 0.28],
        [349.23, 0.24],
        [369.99, 0.24],
        [392.0, 0.34],
        [0, 0.10],
      ],
    },
    {
      name: "Midnight",
      bpm: 110,
      notes: [
        [440.0, 0.20],
        [415.3, 0.20],
        [392.0, 0.22],
        [369.99, 0.26],
        [392.0, 0.22],
        [415.3, 0.22],
        [440.0, 0.30],
        [0, 0.10],
      ],
    },
    {
      name: "Shadow Step",
      bpm: 118,
      notes: [
        [523.25, 0.16],
        [493.88, 0.16],
        [466.16, 0.18],
        [440.0, 0.22],
        [466.16, 0.18],
        [493.88, 0.18],
        [523.25, 0.26],
        [0, 0.10],
      ],
    },
  ],
  colorful: [
    {
      name: "Bouncy",
      bpm: 136,
      notes: [
        [659.25, 0.14],
        [622.25, 0.14],
        [659.25, 0.14],
        [783.99, 0.18],
        [0, 0.08],
        [659.25, 0.14],
        [523.25, 0.18],
        [587.33, 0.18],
        [0, 0.10],
      ],
    },
    {
      name: "Pop Pop",
      bpm: 140,
      notes: [
        [587.33, 0.14],
        [659.25, 0.14],
        [739.99, 0.14],
        [659.25, 0.14],
        [783.99, 0.18],
        [659.25, 0.14],
        [523.25, 0.20],
        [0, 0.10],
      ],
    },
    {
      name: "Neon",
      bpm: 128,
      notes: [
        [523.25, 0.14],
        [659.25, 0.14],
        [587.33, 0.14],
        [739.99, 0.18],
        [659.25, 0.14],
        [783.99, 0.18],
        [698.46, 0.18],
        [0, 0.10],
      ],
    },
  ],
};

async function pickSongForFile(file) {
  const mood = await analyzeMoodFromFile(file);
  const pool = SONG_LIBRARY[mood] || SONG_LIBRARY.bright;
  const key = `${mood}|${file.name}|${file.size}|${file.type}|${file.lastModified || 0}`;
  const idx = hash(key) % pool.length;
  return pool[idx];
}

async function analyzeMoodFromFile(file) {
  // 이미지가 너무 크면 느려질 수 있으니 작은 샘플로 축소해서 분석
  try {
    const bitmap = await createImageBitmap(file);
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx2d = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx2d) return "bright";

    ctx2d.drawImage(bitmap, 0, 0, size, size);
    const data = ctx2d.getImageData(0, 0, size, size).data;

    let lumSum = 0;
    let satSum = 0;
    let count = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 8) continue; // 투명(혹시) 제외

      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const v = max;
      const s = v === 0 ? 0 : (max - min) / v; // HSV saturation
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b; // perceived luminance

      lumSum += lum;
      satSum += s;
      count += 1;
    }

    if (!count) return "bright";
    const lum = lumSum / count;
    const sat = satSum / count;

    // 룰 기반 분류(간단/안정적)
    if (lum < 0.38) return "dark";
    if (sat < 0.22) return "calm";
    if (lum > 0.72 && sat > 0.35) return "bright";
    return "colorful";
  } catch {
    return "bright";
  }
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function intersectsPoint(clientX, clientY, el) {
  const r = el.getBoundingClientRect();
  return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

function attachAutoplayUnlock() {
  const once = () => {
    player.unlock();
    window.removeEventListener("pointerdown", once);
    window.removeEventListener("keydown", once);
  };
  window.addEventListener("pointerdown", once, { once: true });
  window.addEventListener("keydown", once, { once: true });
}

// --- WebAudio 멜로디 플레이어 ---
function MelodyPlayer() {
  let ctx = null;
  let gain = null;
  let timer = null;
  let song = null;
  let step = 0;
  let playing = false;
  let token = 0;
  const active = new Set();

  function ensure() {
    if (ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    gain = ctx.createGain();
    gain.gain.value = 0.0001;
    gain.connect(ctx.destination);
  }

  function tick() {
    const t = token;
    if (!ctx || !gain || !song) return;
    if (!playing) return;
    if (t !== token) return;

    const [freq, dur] = song.notes[step % song.notes.length];
    step += 1;

    const now = ctx.currentTime;

    if (freq > 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(1.0, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(g);
      g.connect(gain);

      active.add(osc);
      osc.onended = () => active.delete(osc);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    }
  }

  function startTimer() {
    if (!song) return;

    const beatMs = (60_000 / (song.bpm || 120)) * 0.5;
    timer = window.setInterval(tick, beatMs);
    tick();
  }

  function stopAllOscillators() {
    active.forEach((osc) => {
      try {
        osc.stop();
      } catch {
        // ignore
      }
    });
    active.clear();
  }

  this.unlock = async () => {
    ensure();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        // ignore
      }
    }
  };

  this.play = async (nextSong) => {
    ensure();
    if (!ctx) return;

    // 겹침 방지: 기존 재생/잔향 완전 정리
    this.pause();

    song = nextSong;
    step = 0;

    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        // ignore
      }
    }

    token += 1;
    const now = ctx.currentTime;
    try {
      // 부드럽게 페이드 인
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.06);
    } catch {
      // ignore
    }

    if (timer) window.clearInterval(timer);
    startTimer();
    playing = true;
  };

  this.pause = () => {
    if (timer) window.clearInterval(timer);
    timer = null;
    if (playing) {
      playing = false;
      token += 1;
      if (ctx && gain) {
        const now = ctx.currentTime;
        try {
          // 겹침 방지: 즉시 페이드아웃 + 오실레이터 강제 종료
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
        } catch {
          // ignore
        }
      }
      stopAllOscillators();
    }
  };

  this.isPlaying = () => playing;
}
