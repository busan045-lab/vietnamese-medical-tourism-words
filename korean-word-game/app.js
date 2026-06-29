/* =====================================================================
 * 한글 단어 맞추기 (카드 매칭 게임)
 * - 순수 JavaScript (라이브러리 없음)
 * - 상태는 전역 변수 대신 하나의 state 객체로 관리합니다.
 * ===================================================================== */

// ----- 1. 단어 데이터 (나중에 단어를 추가/수정하려면 이 배열만 고치면 됩니다) -----
const WORDS = [
  // image: assets/words/ 폴더에 넣을 이미지 경로. 파일이 없으면 emoji 가 대신 표시됩니다.
  { word: "사과", meaning: "apple", pronunciation: "sa-gwa", image: "./assets/words/apple.png", emoji: "🍎" },
  { word: "학교", meaning: "school", pronunciation: "hak-gyo", image: "./assets/words/school.png", emoji: "🏫" },
  { word: "친구", meaning: "friend", pronunciation: "chin-gu", image: "./assets/words/friend.png", emoji: "👫" },
  { word: "물", meaning: "water", pronunciation: "mul", image: "./assets/words/water.png", emoji: "💧" },
  { word: "집", meaning: "home", pronunciation: "jip", image: "./assets/words/home.png", emoji: "🏠" },
];

// ----- 2. 게임 상태 객체 (전역 변수 최소화) -----
const state = {
  cards: [],        // 카드 배열 (섞인 20장)
  openCards: [],    // 현재 열려 있는(아직 판정 전) 카드들
  attempts: 0,      // 시도 횟수
  matchedPairs: 0,  // 맞춘 쌍의 개수
  isLocked: false,  // true이면 클릭 잠금 (3장 이상 열림 방지)
  lastSpokenWord: null, // "발음 다시 듣기"용으로 마지막으로 연 단어
};

// ----- 3. DOM 요소 캐싱 -----
const els = {
  board: document.getElementById("board"),
  attempts: document.getElementById("attempts"),
  matchedPairs: document.getElementById("matched-pairs"),
  remaining: document.getElementById("remaining"),
  restartBtn: document.getElementById("restart-btn"),
  replayBtn: document.getElementById("replay-btn"),
  winModal: document.getElementById("win-modal"),
  finalAttempts: document.getElementById("final-attempts"),
  modalRestartBtn: document.getElementById("modal-restart-btn"),
  speechStatus: document.getElementById("speech-status"),
  testVoiceBtn: document.getElementById("test-voice-btn"),
};

// ===== 4. 음성(Web Speech API) 설정 =====
const isSpeechSupported = "speechSynthesis" in window;
const synth = isSpeechSupported ? window.speechSynthesis : null;

let koreanVoice = null;     // 선택된 한국어 voice (없으면 null → 기본 voice 사용)
let voicesLoaded = false;   // 음성 목록이 한 번이라도 로드되었는지
let isSpeechReady = false;  // 첫 사용자 제스처로 음성 엔진이 활성화되었는지

/**
 * 음성 상태 문구를 화면에 표시합니다.
 * isWarning=true 면 경고색(주황)으로 표시합니다.
 */
function setSpeechStatus(message, isWarning) {
  els.speechStatus.textContent = message;
  els.speechStatus.classList.toggle("is-warning", !!isWarning);
}

/**
 * 현재 상태에 맞는 음성 안내 문구를 갱신합니다.
 */
function updateSpeechStatus() {
  if (!isSpeechSupported) {
    setSpeechStatus("이 브라우저에서는 음성 지원이 제한될 수 있습니다.", true);
  } else if (!voicesLoaded) {
    setSpeechStatus("음성 준비 중…", false);
  } else if (koreanVoice) {
    setSpeechStatus("한국어 발음 사용 가능", false);
  } else {
    setSpeechStatus("한국어 음성이 없어 발음이 부정확할 수 있습니다.", true);
  }
}

/**
 * 브라우저 음성 목록에서 한국어 voice를 우선순위에 따라 선택합니다.
 *   1) lang === "ko-KR"
 *   2) lang 이 "ko" 로 시작
 *   3) name 에 "Korean" 포함
 *   4) name 에 "한국" 포함
 *   5) name 에 "한국어" 포함
 *   6) 없으면 null (기본 voice 사용)
 */
function loadVoices() {
  if (!isSpeechSupported) return;

  const voices = synth.getVoices();
  if (!voices || voices.length === 0) return; // 아직 로드 전 (모바일에서 흔함)
  voicesLoaded = true;

  koreanVoice =
    voices.find((v) => v.lang === "ko-KR") ||
    voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("ko")) ||
    voices.find((v) => v.name && v.name.includes("Korean")) ||
    voices.find((v) => v.name && v.name.includes("한국")) ||
    voices.find((v) => v.name && v.name.includes("한국어")) ||
    null;

  updateSpeechStatus();
}

// getVoices()는 초기에 빈 배열일 수 있으므로 voiceschanged 이벤트로 다시 로드합니다.
if (isSpeechSupported) {
  updateSpeechStatus();         // 우선 "음성 준비 중…" 표시
  loadVoices();                 // 이미 로드돼 있으면 바로 선택
  synth.onvoiceschanged = loadVoices;
} else {
  updateSpeechStatus();         // 미지원 안내
}

/**
 * 첫 사용자 제스처(카드 클릭/버튼) 안에서 음성 엔진을 활성화합니다.
 * - 모바일은 "사용자 터치 안에서 실행된 speak"만 허용하므로,
 *   여기서는 일시정지 해제 + 음성 목록 로드만 하고, 실제 발화는 곧바로 이어지는
 *   speakWord()가 담당합니다. (경쟁하는 무음 발화를 만들지 않아 cancel 충돌 방지)
 */
function initSpeechOnce() {
  if (!isSpeechSupported || isSpeechReady) return;
  try {
    synth.resume();   // 일시정지 상태 해제
    loadVoices();     // 늦게 로드되는 음성 목록 확보 시도
  } catch (err) {
    /* 실패해도 무시 */
  }
  isSpeechReady = true;
}

/**
 * 한글 단어 하나만 한국어 음성으로 읽어 줍니다.
 * - 반드시 사용자 클릭/터치 이벤트 안에서 호출됩니다 (모바일 자동재생 정책 대응).
 * - 영어 meaning / romanization 은 절대 읽지 않습니다 (word 만 전달).
 * - 오류가 나도 앱이 멈추지 않도록 try/catch 로 감쌉니다.
 */
function speakWord(word) {
  if (!word) return;

  if (!("speechSynthesis" in window)) {
    setSpeechStatus("이 브라우저에서는 음성 지원이 제한될 수 있습니다.", true);
    return;
  }

  try {
    // 이전 음성이 겹치지 않도록 먼저 취소하고, 일시정지 상태를 깨웁니다.
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();

    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = "ko-KR";    // 한국어
    utterance.rate = 0.78;       // 천천히
    utterance.pitch = 1;         // 기본 음 높이
    utterance.volume = 1;        // 최대 볼륨

    // 한국어 voice를 "매 호출 시" 직접 선택 (모바일에서 늦게 로드되는 음성 대응)
    const voices = window.speechSynthesis.getVoices();
    const pickedVoice =
      voices.find((v) => v.lang === "ko-KR") ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("ko")) ||
      voices.find((v) => v.name && v.name.includes("Korean")) ||
      voices.find((v) => v.name && v.name.includes("한국")) ||
      voices.find((v) => v.name && v.name.includes("한국어"));

    if (pickedVoice) {
      utterance.voice = pickedVoice;
      koreanVoice = pickedVoice; // 상태 문구 갱신용으로 캐시도 갱신
    }

    // 화면에서 직접 확인할 수 있도록 음성 진행 상태를 상태줄에 표시합니다.
    if (voices.length === 0) {
      setSpeechStatus("⚠ 이 기기에 음성(TTS)이 없습니다. 소리가 안 날 수 있어요.", true);
    }
    utterance.onstart = () => setSpeechStatus(`🔊 재생 중: ${word}`, false);
    utterance.onend = () => updateSpeechStatus();
    utterance.onerror = (e) =>
      setSpeechStatus(`음성 오류: ${e.error || "재생 실패"}`, true);

    window.speechSynthesis.speak(utterance);
  } catch (error) {
    setSpeechStatus("음성 재생 오류가 발생했습니다.", true);
    console.error("음성 재생 오류:", error);
  }
}

/**
 * 배열을 무작위로 섞습니다 (Fisher-Yates 알고리즘).
 */
function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * 10개 단어를 2장씩 복제해 20장의 카드 배열을 만들고 섞습니다.
 */
function createCards() {
  const duplicated = [];
  WORDS.forEach((item, index) => {
    // 같은 단어 2장을 만들되 각 카드는 고유 id를 가집니다.
    duplicated.push({ id: `${index}-a`, ...item });
    duplicated.push({ id: `${index}-b`, ...item });
  });
  return shuffle(duplicated);
}

/**
 * 카드 한 장의 DOM(button)을 생성합니다.
 * - button 요소라서 키보드(Enter/Space) 접근이 기본 지원됩니다.
 */
function createCardElement(card) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "card";
  button.dataset.id = card.id;
  button.dataset.word = card.word;
  button.setAttribute("aria-label", "뒤집힌 카드, 클릭해서 열기");

  // 앞면 순서: 이미지 → 한글 단어 → 영어 뜻 → 로마자 발음
  button.innerHTML = `
    <span class="card__inner">
      <span class="card__face card__back" aria-hidden="true"></span>
      <span class="card__face card__front">
        <span class="card__img-wrap">
          <img class="card__img" src="${card.image}" alt="${card.meaning}" />
          <span class="card__emoji" aria-hidden="true">${card.emoji || "🔤"}</span>
        </span>
        <span class="card__word">${card.word}</span>
        <span class="card__meaning">${card.meaning}</span>
        <span class="card__pron">${card.pronunciation}</span>
      </span>
    </span>
  `;

  // 이미지 로드 실패 시(파일이 아직 없을 때) 이미지를 숨기고 emoji 아이콘으로 대체합니다.
  const img = button.querySelector(".card__img");
  if (img) {
    img.addEventListener("error", () => {
      img.closest(".card__img-wrap").classList.add("img-failed");
    });
  }

  // 클릭(및 키보드 Enter/Space)으로 카드 열기
  button.addEventListener("click", () => handleCardClick(button, card));
  return button;
}

/**
 * 카드를 클릭했을 때의 처리.
 */
function handleCardClick(button, card) {
  // 첫 클릭(사용자 제스처) 안에서 음성 엔진을 활성화합니다. (모바일 대응)
  initSpeechOnce();

  // 잠금 중이거나, 이미 열린/맞춘 카드면 무시합니다.
  if (state.isLocked) return;
  if (button.classList.contains("is-open")) return;
  if (button.classList.contains("is-matched")) return;

  openCard(button, card);

  // 두 장이 열리면 판정합니다.
  if (state.openCards.length === 2) {
    state.attempts += 1;
    updateStatus();
    checkForMatch();
  }
}

/**
 * 카드를 엽니다 (뒤집고, 음성 재생, 상태 갱신).
 */
function openCard(button, card) {
  button.classList.add("is-open");
  button.setAttribute("aria-label", `${card.word}, ${card.meaning}`);
  state.openCards.push({ button, card });

  // 마지막으로 연 단어 저장 → "발음 다시 듣기" 활성화
  state.lastSpokenWord = card.word;
  els.replayBtn.disabled = false;

  // 카드가 열리는 "즉시" 발음 (setTimeout 없이, 사용자 터치 흐름 안에서)
  console.log("카드 클릭 발음:", card.word); // (확인용)
  speakWord(card.word); // 한글 단어만 읽습니다.
}

/**
 * 열린 두 카드가 같은 단어인지 판정합니다.
 */
function checkForMatch() {
  const [first, second] = state.openCards;
  const isMatch = first.card.word === second.card.word;

  // 판정하는 동안 추가 클릭을 막습니다 (3장 이상 열림 방지).
  state.isLocked = true;

  if (isMatch) {
    markAsMatched(first.button);
    markAsMatched(second.button);
    state.matchedPairs += 1;
    state.openCards = [];
    state.isLocked = false;
    updateStatus();
    checkForWin();
  } else {
    // 다르면 약 1초 뒤에 다시 뒤집습니다.
    setTimeout(() => {
      closeCard(first.button, first.card);
      closeCard(second.button, second.card);
      state.openCards = [];
      state.isLocked = false;
    }, 1000);
  }
}

/**
 * 성공한 카드 처리: 열린 상태로 유지하고 성공 표시를 추가합니다.
 */
function markAsMatched(button) {
  button.classList.remove("is-open");
  button.classList.add("is-matched");
  button.setAttribute("aria-label", `${button.dataset.word}, 맞춤 완료`);

  // 색상만으로 구분하지 않도록 "✓ 맞음" 텍스트 아이콘을 추가합니다.
  const front = button.querySelector(".card__front");
  if (front && !front.querySelector(".card__check")) {
    const check = document.createElement("span");
    check.className = "card__check";
    check.textContent = "✓ 성공";
    front.appendChild(check);
  }
}

/**
 * 틀린 카드를 다시 뒤집습니다.
 */
function closeCard(button, card) {
  button.classList.remove("is-open");
  button.setAttribute("aria-label", "뒤집힌 카드, 클릭해서 열기");
}

/**
 * 상태 표시 영역을 갱신합니다.
 */
function updateStatus() {
  const totalPairs = WORDS.length;
  const remainingCards = (totalPairs - state.matchedPairs) * 2;

  els.attempts.textContent = state.attempts;
  els.matchedPairs.textContent = `${state.matchedPairs} / ${totalPairs}`;
  els.remaining.textContent = remainingCards;
}

/**
 * 모든 쌍을 맞췄는지 확인하고, 맞췄으면 완료 모달을 보여줍니다.
 */
function checkForWin() {
  if (state.matchedPairs === WORDS.length) {
    els.finalAttempts.textContent = state.attempts;
    // 약간의 지연을 두어 마지막 카드 애니메이션을 본 뒤 모달을 띄웁니다.
    setTimeout(() => {
      els.winModal.hidden = false;
    }, 500);
  }
}

/**
 * 게임을 완전히 초기화합니다 (새로고침 없이 다시 시작).
 */
function initGame() {
  // 진행 중인 음성 정지
  if (isSpeechSupported) window.speechSynthesis.cancel();

  // 상태 초기화
  state.cards = createCards();
  state.openCards = [];
  state.attempts = 0;
  state.matchedPairs = 0;
  state.isLocked = false;
  state.lastSpokenWord = null;

  // 화면 초기화
  els.board.innerHTML = "";
  state.cards.forEach((card) => {
    els.board.appendChild(createCardElement(card));
  });

  els.replayBtn.disabled = true;
  els.winModal.hidden = true;
  updateStatus();
}

// ----- 5. 이벤트 연결 -----
els.restartBtn.addEventListener("click", initGame);
els.modalRestartBtn.addEventListener("click", initGame);

// "발음 다시 듣기": 마지막으로 연 카드 단어가 있을 때만 작동
// (matched / unmatched 와 무관하게 마지막으로 열었던 단어를 다시 읽어 줍니다)
els.replayBtn.addEventListener("click", () => {
  if (state.lastSpokenWord) speakWord(state.lastSpokenWord);
});

// "발음 테스트": 카드 클릭과 "동일한" speakWord 함수를 사용합니다.
els.testVoiceBtn.addEventListener("click", () => {
  initSpeechOnce();     // 사용자 제스처 안에서 음성 엔진 활성화
  speakWord("사과");    // 카드 클릭과 같은 함수로 "사과" 읽기
});

// ----- 6. 앱 시작 -----
initGame();
