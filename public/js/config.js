export const SHOW_CONFIG = {
  title: 'Fun Facts Daily',
  tagline: 'Daily curiosity, games, playlists & rabbit holes',
  host: 'Kyle Wood',
  contactEmail: 'funfactsdailypod@gmail.com',
  rssFeedUrl: 'https://feeds.megaphone.fm/ARML3789803370',
  appleShowId: '1810507693',
  appleShowUrl: 'https://podcasts.apple.com/us/podcast/fun-facts-daily/id1810507693',
  appleReviewUrl: 'https://podcasts.apple.com/us/podcast/fun-facts-daily/id1810507693?action=write-review',
  patreonUrl: 'https://www.patreon.com/cw/FunFactsDailyPod',
  publicHubUrl: 'https://www.funfactsdailypodcast.com',
  podlinkUrl: 'https://pod.link/1810507693',
  defaultArtwork:
    'https://megaphone.imgix.net/podcasts/fe3784ae-198b-11f0-91a3-0f6a7cb73d31/image/68ba595ba6ba941c972898366cb62e76.png?ixlib=rails-4.3.1&max-w=600&max-h=600&fit=crop&auto=format,compress',
  points: {
    triviaCorrect: 100,
    twoTruthsCorrect: 100,
    twoTruthsAttempt: 25,
    playlistQuestionCorrect: 100,
    playlistQuestBonus: 200,
    episodeListenBonus: 100,
    friendsCorrectBase: 100,
    friendsFirstBonus: 50,
    friendsSecondBonus: 20
  }
};

export const CLOUD_CONFIG = {
  supabaseUrl: 'https://bvxpgmhceljtoqppjhvy.supabase.co',
  supabaseAnonKey:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2eHBnbWhjZWxqdG9xcHBqaHZ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQwNzMyMDIsImV4cCI6MjEwOTY0OTIwMn0.CnB5eFwkDJRPBBOLp9vS0x2tuXjP8PYZsHIh7JbSQJA'
};

export const CATEGORIES = [
  { id: 'ALL', label: 'All Topics', icon: '✨', color: '#FFD23F' },
  { id: 'Food', label: 'Food', icon: '🍕', color: '#FF6B4A' },
  { id: 'Animals', label: 'Animals', icon: '🐾', color: '#FF9F1C' },
  { id: 'History', label: 'History', icon: '🏛️', color: '#E76F51' },
  { id: 'Science', label: 'Science', icon: '🔬', color: '#00A896' },
  { id: 'Space', label: 'Space', icon: '🚀', color: '#5B5FE8' },
  { id: 'Art', label: 'Art', icon: '🎨', color: '#C77DFF' },
  { id: 'Music', label: 'Music', icon: '🎵', color: '#FF4D8D' },
  { id: 'Geography', label: 'Geography', icon: '🌍', color: '#2EC4B6' },
  { id: 'Everyday Objects', label: 'Everyday Objects', icon: '💡', color: '#F4A261' },
  { id: 'People', label: 'People', icon: '🌟', color: '#3A86FF' },
  { id: 'The Human Body', label: 'The Human Body', icon: '🧠', color: '#EF476F' }
];

export const CATEGORY_META = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export const AVATARS = [
  { id: 'fox', emoji: '🦊', name: 'Clever Fox', bg: '#FF9F1C' },
  { id: 'owl', emoji: '🦉', name: 'Wise Owl', bg: '#FFD23F' },
  { id: 'octopus', emoji: '🐙', name: 'Curious Octo', bg: '#FF4D8D' },
  { id: 'dino', emoji: '🦖', name: 'Dino Detective', bg: '#00A896' },
  { id: 'rocket', emoji: '🚀', name: 'Star Explorer', bg: '#5B5FE8' },
  { id: 'palette', emoji: '🎨', name: 'Art Rebel', bg: '#C77DFF' },
  { id: 'taco', emoji: '🌮', name: 'Food Historian', bg: '#FF6B4A' },
  { id: 'globe', emoji: '🌎', name: 'Globetrotter', bg: '#2EC4B6' },
  { id: 'brain', emoji: '🧠', name: 'Fact Machine', bg: '#EF476F' },
  { id: 'music', emoji: '🎸', name: 'Melody Buff', bg: '#3A86FF' }
];

const catListens = (s, cat) => Number(s.categoryListenCounts?.[cat] || 0);

export const LISTENING_BADGES = [
  {
    id: 'listen_animals',
    title: 'Animal Expert',
    icon: '🐾',
    color: '#FF9F1C',
    category: 'Animals',
    target: 10,
    description: 'Listen to 10 Animal episodes.',
    check: (s) => catListens(s, 'Animals') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Animals'), 10), 10]
  },
  {
    id: 'listen_food',
    title: 'Food Historian',
    icon: '🍕',
    color: '#FF6B4A',
    category: 'Food',
    target: 10,
    description: 'Listen to 10 Food episodes.',
    check: (s) => catListens(s, 'Food') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Food'), 10), 10]
  },
  {
    id: 'listen_space',
    title: 'Space Explorer',
    icon: '🚀',
    color: '#5B5FE8',
    category: 'Space',
    target: 10,
    description: 'Listen to 10 Space episodes.',
    check: (s) => catListens(s, 'Space') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Space'), 10), 10]
  },
  {
    id: 'listen_history',
    title: 'Time Traveler',
    icon: '🏛️',
    color: '#E76F51',
    category: 'History',
    target: 10,
    description: 'Listen to 10 History episodes.',
    check: (s) => catListens(s, 'History') >= 10,
    progress: (s) => [Math.min(catListens(s, 'History'), 10), 10]
  },
  {
    id: 'listen_science',
    title: 'Lab Whiz',
    icon: '🔬',
    color: '#00A896',
    category: 'Science',
    target: 10,
    description: 'Listen to 10 Science episodes.',
    check: (s) => catListens(s, 'Science') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Science'), 10), 10]
  },
  {
    id: 'listen_art',
    title: 'Art Aficionado',
    icon: '🎨',
    color: '#C77DFF',
    category: 'Art',
    target: 10,
    description: 'Listen to 10 Art episodes.',
    check: (s) => catListens(s, 'Art') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Art'), 10), 10]
  },
  {
    id: 'listen_music',
    title: 'Music Maven',
    icon: '🎵',
    color: '#FF4D8D',
    category: 'Music',
    target: 10,
    description: 'Listen to 10 Music episodes.',
    check: (s) => catListens(s, 'Music') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Music'), 10), 10]
  },
  {
    id: 'listen_geo',
    title: 'World Wanderer',
    icon: '🌍',
    color: '#2EC4B6',
    category: 'Geography',
    target: 10,
    description: 'Listen to 10 Geography episodes.',
    check: (s) => catListens(s, 'Geography') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Geography'), 10), 10]
  },
  {
    id: 'listen_everyday',
    title: 'Everyday Sleuth',
    icon: '💡',
    color: '#F4A261',
    category: 'Everyday Objects',
    target: 10,
    description: 'Listen to 10 Everyday Objects episodes.',
    check: (s) => catListens(s, 'Everyday Objects') >= 10,
    progress: (s) => [Math.min(catListens(s, 'Everyday Objects'), 10), 10]
  },
  {
    id: 'listen_people',
    title: 'Biography Buff',
    icon: '🌟',
    color: '#3A86FF',
    category: 'People',
    target: 10,
    description: 'Listen to 10 People episodes.',
    check: (s) => catListens(s, 'People') >= 10,
    progress: (s) => [Math.min(catListens(s, 'People'), 10), 10]
  },
  {
    id: 'listen_body',
    title: 'Body Specialist',
    icon: '🧠',
    color: '#EF476F',
    category: 'The Human Body',
    target: 10,
    description: 'Listen to 10 Human Body episodes.',
    check: (s) => catListens(s, 'The Human Body') >= 10,
    progress: (s) => [Math.min(catListens(s, 'The Human Body'), 10), 10]
  }
];

export const ACHIEVEMENT_BADGES = [
  {
    id: 'first_listen',
    title: 'Curious Ears',
    icon: '🎧',
    color: '#FFD23F',
    description: 'Listen to your first Fun Facts Daily episode in the hub.',
    check: (s) => (s.listenedGuids?.length || 0) >= 1,
    progress: (s) => [Math.min(s.listenedGuids?.length || 0, 1), 1]
  },
  {
    id: 'lie_detector',
    title: 'Lie Detector',
    icon: '🕵️',
    color: '#FF4D6D',
    description: 'Spot 5 lies in Two Truths and a Lie.',
    check: (s) => (s.twoTruthsCorrect || 0) >= 5,
    progress: (s) => [Math.min(s.twoTruthsCorrect || 0, 5), 5]
  },
  {
    id: 'quest_finisher',
    title: 'Playlist Quester',
    icon: '📋',
    color: '#00A896',
    description: 'Complete a Playlist Trivia Quest from start to finish.',
    check: (s) => (s.playlistScorecards?.length || 0) >= 1,
    progress: (s) => [Math.min(s.playlistScorecards?.length || 0, 1), 1]
  },
  {
    id: 'globe_spinner',
    title: 'Globe Explorer',
    icon: '🧭',
    color: '#2EC4B6',
    description: 'Explore 5 episodes on the 3D Global Explorer.',
    check: (s) => (s.globeExploredGuids?.length || 0) >= 5,
    progress: (s) => [Math.min(s.globeExploredGuids?.length || 0, 5), 5]
  },
  {
    id: 'tip_flipper',
    title: 'Life Hack Collector',
    icon: '🃏',
    color: '#FFB703',
    description: 'Flip 5 cards in News You Can Use.',
    check: (s) => (s.tipsFlippedIds?.length || 0) >= 5,
    progress: (s) => [Math.min(s.tipsFlippedIds?.length || 0, 5), 5]
  },
  {
    id: 'trivia_10',
    title: 'Trivia Regular',
    icon: '⚡',
    color: '#FF7A00',
    description: 'Answer 10 archive trivia questions correctly.',
    check: (s) => (s.triviaCorrect || 0) >= 10,
    progress: (s) => [Math.min(s.triviaCorrect || 0, 10), 10]
  },
  {
    id: 'pts_250',
    title: 'Curiosity Spark',
    icon: '✨',
    color: '#FFD23F',
    description: 'Earn 1,000 universal points across the site.',
    check: (s) => (s.totalPoints || 0) >= 1000,
    progress: (s) => [Math.min(s.totalPoints || 0, 1000), 1000]
  },
  {
    id: 'pts_1000',
    title: 'Fun Facts Legend',
    icon: '🏆',
    color: '#C77DFF',
    description: 'Earn 5,000 universal points across trivia, games & listening.',
    check: (s) => (s.totalPoints || 0) >= 5000,
    progress: (s) => [Math.min(s.totalPoints || 0, 5000), 5000]
  },
  {
    id: 'party_starter',
    title: 'Party Host',
    icon: '🤝',
    color: '#3A86FF',
    description: 'Host or join a Play with Friends trivia match.',
    check: (s) => Boolean(s.groupGamePlayed),
    progress: (s) => [s.groupGamePlayed ? 1 : 0, 1]
  },
  {
    id: 'topic_pitcher',
    title: 'Show Producer',
    icon: '📬',
    color: '#FF6B4A',
    description: 'Submit a topic suggestion for a future episode.',
    check: (s) => Boolean(s.topicSuggested),
    progress: (s) => [s.topicSuggested ? 1 : 0, 1]
  },
  {
    id: 'sharer',
    title: 'Fact Sharer',
    icon: '📣',
    color: '#00BFA6',
    description: 'Share a fact, tip, or scorecard with friends or family.',
    check: (s) => (s.cardsSharedCount || 0) >= 1,
    progress: (s) => [Math.min(s.cardsSharedCount || 0, 1), 1]
  },
  {
    id: 'clue_master',
    title: 'Clue Detective',
    icon: '🔍',
    color: '#5B5FE8',
    description: 'Solve 3 mysteries in 5 Clues, 1 Topic.',
    check: (s) => (s.fiveCluesSolved || 0) >= 3,
    progress: (s) => [Math.min(s.fiveCluesSolved || 0, 3), 3]
  },
  {
    id: 'heart_curator',
    title: 'Curator',
    icon: '❤️',
    color: '#FF4D6D',
    description: 'Like 5 facts or episodes to build your Favorites playlist.',
    check: (s) => (s.likedGuids?.length || 0) >= 5,
    progress: (s) => [Math.min(s.likedGuids?.length || 0, 5), 5]
  }
];

export const ALL_BADGES = [...LISTENING_BADGES, ...ACHIEVEMENT_BADGES];

const BLOCKED_PATTERNS = [
  /f+u+c+k/i,
  /s+h+i+t/i,
  /b+i+t+c+h/i,
  /a+s+s+h+o+l/i,
  /d+a+m+n/i,
  /c+u+n+t/i,
  /d+i+c+k/i,
  /p+o+r+n/i,
  /n+a+z+i/i,
  /s+l+u+t/i,
  /b+a+s+t+a+r+d/i
];

export function isFamilyFriendlyText(input) {
  const clean = String(input || '').trim();
  if (!clean) return false;
  return !BLOCKED_PATTERNS.some((re) => re.test(clean));
}

export function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function formatPubDate(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
