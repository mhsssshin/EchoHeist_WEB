// English (default) and Korean. Language comes from SDK.user.systemInfo.locale (PRD §6),
// unsupported locales fall back to English; the pause menu can override it.
const EN = {
  title: 'ECHO HEIST', subtitle: '8-SECOND LOOP', play: 'PLAY', continue: 'CONTINUE', chambers: 'CHAMBERS', lab: 'GADGET LAB', daily: 'DAILY VAULT',
  loop: 'LOOP', of: '/', chamber: 'CHAMBER', sector: 'SECTOR', rewind: 'REWIND', secured: 'VAULT SECURED', escape: 'ESCAPE!', undo: 'UNDO', pause: 'PAUSED', resume: 'RESUME',
  restart: 'RESTART CHAMBER', retryLoop: 'RETRY LOOP', undoEcho: 'UNDO LAST ECHO', menu: 'MAIN MENU', sound: 'SOUND', on: 'ON', off: 'OFF', language: 'LANGUAGE',
  ready: 'MOVE TO START', go: 'GO', lbl1: '1. STAND ON PAD', lbl2: '2. YOUR ECHO HOLDS IT — GRAB VAULT!',
  detected: 'DETECTED', zapped: 'ZAPPED', fell: 'FELL', retrying: 'LOOP RESTART',
  outTitle: 'OUT OF LOOPS', outBody: 'Every loop is used. Your echoes stay where they are.', overclock: '+1 OVERCLOCK LOOP', overclockShards: '+1 LOOP', adUnavailable: 'Ad unavailable — try again later',
  clear: 'VAULT EXTRACTED', loopsUsed: 'LOOPS', par: 'PAR', time: 'TIME', shards: 'SHARDS', next: 'NEXT CHAMBER', replay: 'MASTER REPLAY', retry: 'RETRY',
  claim1: 'CLAIM 1×', claim2: 'CLAIM 2×', sectorClear: 'SECTOR CLEAR', masterReplay: 'MASTER REPLAY', skip: 'SKIP',
  hint: 'ECHO HINT', hintBody: 'Shows the route of this loop as a dotted line for 5 seconds.', hintAd: 'SHOW HINT', hintShards: 'SHOW HINT', hintFree: 'SHOW HINT (UNLOCKED)', close: 'CLOSE',
  locked: 'LOCKED', unlock: 'UNLOCK', upgrade: 'UPGRADE', maxed: 'MAX', owned: 'OWNED', level: 'LV', needShards: 'Not enough Shards',
  unlockSector1: 'Clear Sector 1', newGadget: 'NEW GADGET', fieldIssue: 'Chambers lend the gadgets they need (Lv.1 if you do not own them).',
  g_dash: 'PHASE DASH', g_shield: 'PRISM SHIELD', g_emp: 'EMP PULSE', g_lure: 'HOLO-LURE',
  gd_dash: 'Short burst. Drones cannot see you mid-dash. Lasers still hit.', gd_shield: 'Front shield that blocks lasers. Slower while up. Press again to lower.', gd_emp: 'Freezes drones in range.', gd_lure: 'Sound pulse: nearby drones stare at it.',
  st_cd: 'Cooldown', st_dist: 'Distance', st_dur: 'Duration', st_width: 'Width', st_radius: 'Radius',
  dailyTitle: 'DAILY VAULT', dailyBody: 'A new 3-stage vault every day. Same vault for everyone.', stage: 'STAGE', streak: 'STREAK', dailyDone: 'CLEARED TODAY', dailyReward: 'Reward', start: 'START', generating: 'DECRYPTING VAULT…', days: 'days',
  allClear: 'ALL CHAMBERS CLEAR', thanks: 'Omega Core breached. Try the Daily Vault for a fresh heist every day.',
  ad: 'Ad', tapResume: 'TAP TO RESUME', rotate: 'Rotate your device for a bigger view',
  keysHelp: 'MOVE WASD/↑↓←→ · GADGET SPACE · REWIND R · UNDO Z · SWAP Q', gadget: 'GADGET', swap: 'SWAP',
  stars: 'STARS', best: 'BEST', newBest: 'NEW BEST', firstClear: 'FIRST CLEAR', hintUsed: 'Hint',
  s1: 'Glass Corridor', s2: 'Prism Grid', s3: 'Drone Foundry', s4: 'Omega Core',
};
export type LocKey = keyof typeof EN;
const KO: Partial<Record<LocKey, string>> = {
  subtitle: '8초 루프', play: '플레이', continue: '계속하기', chambers: '챔버', lab: '가젯 랩', daily: '데일리 볼트',
  loop: '루프', chamber: '챔버', sector: '섹터', rewind: '되감기', secured: '금고 확보', escape: '탈출!', undo: '취소', pause: '일시정지', resume: '계속',
  restart: '챔버 재시작', retryLoop: '루프 다시', undoEcho: '마지막 에코 삭제', menu: '메인 메뉴', sound: '사운드', on: '켜짐', off: '꺼짐', language: '언어',
  ready: '움직이면 시작', go: '시작', lbl1: '1. 발판 위에 서기', lbl2: '2. 에코가 문을 연다 — 볼트 회수!',
  detected: '발각됨', zapped: '레이저 피격', fell: '추락', retrying: '루프 재시작',
  outTitle: '루프 소진', outBody: '모든 루프를 사용했습니다. 에코는 그대로 유지됩니다.', overclock: '+1 오버클럭 루프', overclockShards: '+1 루프', adUnavailable: '광고를 불러올 수 없습니다 — 잠시 후 다시 시도하세요',
  clear: '볼트 탈취 성공', loopsUsed: '루프', par: '기준', time: '시간', shards: '샤드', next: '다음 챔버', replay: '마스터 리플레이', retry: '재도전',
  claim1: '1× 받기', claim2: '2× 받기', sectorClear: '섹터 클리어', masterReplay: '마스터 리플레이', skip: '건너뛰기',
  hint: '에코 힌트', hintBody: '이번 루프의 동선을 5초간 점선으로 보여줍니다.', hintAd: '힌트 보기', hintShards: '힌트 보기', hintFree: '힌트 보기 (해금됨)', close: '닫기',
  locked: '잠김', unlock: '해금', upgrade: '업그레이드', maxed: '최대', owned: '보유', needShards: '샤드가 부족합니다',
  unlockSector1: '섹터 1 클리어', newGadget: '새 가젯', fieldIssue: '챔버는 필요한 가젯을 빌려줍니다 (미보유 시 Lv.1).',
  g_dash: '페이즈 대시', g_shield: '프리즘 실드', g_emp: 'EMP 펄스', g_lure: '홀로 루어',
  gd_dash: '짧은 돌진. 대시 중엔 드론이 못 봅니다. 레이저는 맞습니다.', gd_shield: '레이저를 막는 전방 방패. 켜면 느려지며 다시 누르면 해제.', gd_emp: '범위 안 드론을 정지시킵니다.', gd_lure: '소리 파동: 주변 드론이 그곳을 바라봅니다.',
  st_cd: '쿨타임', st_dist: '거리', st_dur: '지속', st_width: '폭', st_radius: '반경',
  dailyTitle: '데일리 볼트', dailyBody: '매일 새로운 3단계 볼트. 모두에게 같은 볼트.', stage: '단계', streak: '연속', dailyDone: '오늘 클리어', dailyReward: '보상', start: '시작', generating: '볼트 해독 중…', days: '일',
  allClear: '모든 챔버 클리어', thanks: '오메가 코어 돌파! 매일 새로운 데일리 볼트에 도전하세요.',
  tapResume: '탭하여 계속', rotate: '기기를 가로로 돌려 크게 보세요',
  keysHelp: '이동 WASD/방향키 · 가젯 SPACE · 되감기 R · 취소 Z · 교체 Q', gadget: '가젯', swap: '교체',
  stars: '별', best: '최고', newBest: '신기록', firstClear: '첫 클리어', hintUsed: '힌트',
  s1: '유리 회랑', s2: '프리즘 그리드', s3: '드론 주조소', s4: '오메가 코어',
};

let lang: 'en' | 'ko' = 'en';
export function setLang(l: string) { lang = l.toLowerCase().startsWith('ko') ? 'ko' : 'en'; document.documentElement.lang = lang; }
export const getLang = () => lang;
export function t(k: LocKey): string { return (lang === 'ko' && KO[k]) || EN[k]; }
