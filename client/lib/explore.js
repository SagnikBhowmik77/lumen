// Every feature area outside the chat, with a line on each of its tabs and a short "about" panel
// (what it does, things to try, good to know). Used by FeatureShell for the Explore rail, the page
// header, the tab cards and the side panel. Copy rules (CLAUDE.md): short, specific, no hype, and
// only what the feature really does. A tab's optional Icon (Lucide) replaces the emoji in its label.
import {
  Accessibility, AlarmClock, Award, Baby, BookA, Bookmark, Bot, Brain, CalendarClock, CalendarDays, CircleCheckBig, Clapperboard, Code, Compass, Crown, FileText, FolderSearch, Gamepad2, Gift, GraduationCap, Headphones, History, ImageIcon, Lamp, Landmark, Layers, LayoutGrid, Library, Lightbulb, ListChecks, Mail, Megaphone, MessageSquareText, MessagesSquare, Mic, MonitorPlay, Moon, Newspaper, NotebookPen, NotebookText, PenLine, Pill, Plane, Plug, Repeat, Rocket, ScanSearch, School, Sparkles, Sprout, Star, Tags, Timer, Trash2, Users, Wallet, Webcam, Workflow,
} from 'lucide-react';

export const AREAS = [
  {
    key: 'saved', href: '/saved', name: 'Saved messages', Icon: Bookmark,
    blurb: 'Replies you kept with “Save message”, in one place.',
    about: {
      what: 'Any reply can be saved from the menu under it, so the answers worth keeping are never lost in a long chat.',
      try: ['Ask “Make a table of 3 major rivers of India”, then save the reply', 'Open a saved reply to jump back into its chat'],
      note: 'Only you can see your saved messages.',
    },
  },
  {
    key: 'learn', href: '/learn', name: 'Learn', Icon: GraduationCap,
    blurb: 'Turn your chats into flashcards, quizzes and notes, and keep revising.',
    tabs: {
      review: { Icon: Repeat, blurb: 'Cards due today', what: 'Spaced repetition: each card comes back after 1, 3 and 7 days, so you revise just before you would forget.', try: ['Make flashcards from a chat (chat ⋯ → Make flashcards), then come back tomorrow'], note: 'Only cards that are due show up here.' },
      decks: { Icon: Layers, blurb: 'Flip, mark easy or hard', what: 'Decks made from your chats. Flip a card, then mark how well you knew it.', try: ['Chat about photosynthesis, then chat ⋯ → Make flashcards'], note: 'Marking a card schedules its next review.' },
      quizzes: { Icon: ListChecks, blurb: 'Score and explanations', what: 'Multiple-choice quizzes built from a chat, with the reason behind every answer.', try: ['Chat ⋯ → Quiz me on this chat', 'Retake a quiz to beat your score'], note: 'Wrong answers come with an explanation.' },
      notes: { Icon: NotebookPen, blurb: 'Notes and to-dos from chats', what: 'Clean study notes and a to-do list pulled out of a conversation.', try: ['Chat ⋯ → Make notes & to-dos on a long study chat'], note: 'Tick to-dos off here as you finish them.' },
      vocab: { Icon: BookA, blurb: 'Words with meaning and example', what: 'A personal word list. Each word gets a plain meaning and an example sentence.', try: ['Add “ubiquitous”', 'Add a word you met in a news article today'], note: 'Your list is kept with your account.' },
      check: { Icon: ScanSearch, blurb: 'Find the step that went wrong', what: 'Upload a photo of your handwritten working and Lumen points to the first step with a mistake.', try: ['A photo of a solved equation with one wrong step'], note: 'It explains the mistake rather than just giving the answer.' },
      focus: { Icon: Timer, blurb: 'Pomodoro timer', what: 'A focus timer with short breaks. Your focus time shows up in your daily digest.', try: ['Start a 25-minute session before revising'], note: 'Take the break when it comes; it helps the next session.' },
    },
  },
  {
    key: 'time', href: '/time', name: 'Memory and time', Icon: History,
    blurb: 'What Lumen remembers about you, and messages for later.',
    tabs: {
      timeline: { Icon: History, blurb: 'Memories by date', what: 'Everything Lumen remembered, changed or forgot about you, in order. Forgotten memories leave no words behind.', try: ['In a chat: “Remember that my board exam is on 15 March”'], note: 'Edit or delete memories in Settings → Memory.' },
      reminders: { Icon: AlarmClock, blurb: 'Lumen messages you later', what: 'A message that arrives in Lumen, and as a notification on your devices, at the time you choose.', try: ['In a chat: “Message me on Friday to revise chemistry”'], note: 'Ask in any chat, or add one here.' },
      letters: { Icon: Mail, blurb: 'A sealed letter to yourself', what: 'Write to your future self. It stays sealed, even from you, until the day it arrives.', try: ['What you hope will have changed in 3 months'], note: 'You pick the delivery date.' },
      digest: { Icon: Newspaper, blurb: 'Your day, summed up', what: 'Made from your own chats, to-dos, reviews, focus time and reminders.', try: ['Turn it on and check back tomorrow'], note: 'No AI request, and it never reads your journal.' },
      journal: { Icon: NotebookText, blurb: 'A private mood journal', what: 'A few words a day on how you feel, with gentle ideas when a day is hard.', try: ['Write one line about today'], note: 'Encrypted: only you can read it, and the AI never sees it.' },
    },
  },
  {
    key: 'brain', href: '/brain', name: 'Second brain', Icon: Brain,
    blurb: 'Search your past chats by meaning, and give Lumen your own documents.',
    tabs: {
      ask: { Icon: MessageSquareText, blurb: 'Search chats by meaning', what: 'Finds your earlier questions by meaning, in any language, not just matching words.', try: ['“What did I ask about rivers?”', '“That chat about my GRE plan”'], note: 'Searches only your own chats.' },
      knowledge: { Icon: Library, blurb: 'Your files, used in answers', what: 'PDFs, links, Drive files and Notion pages that Lumen uses when it answers you, with citations.', try: ['Add the Class 10 physics PDF, then ask about chapter 1 in a new chat'], note: 'Switch any item off; “Why did it say that?” shows what was used.' },
      folders: { Icon: FolderSearch, blurb: 'Folders that fill themselves', what: 'Describe a topic once; new chats about it show up in the folder without moving anything.', try: ['A folder called “Exam prep” for physics and maths chats'], note: 'Folders update as you chat.' },
      tags: { Icon: Tags, blurb: 'Tag colours and settings', what: 'Colours for your tags, and how the second brain behaves.', try: ['Add tags to a chat from its ⋯ menu, then colour them here'], note: 'Tags show in the sidebar filter.' },
    },
  },
  {
    key: 'automations', href: '/automations', name: 'Automations', Icon: Workflow,
    blurb: 'Let Lumen do things on a schedule, in steps, or with tools.',
    tabs: {
      scheduled: { Icon: CalendarClock, blurb: 'Prompts that run by themselves', what: 'A prompt that runs on a schedule and lands in its own chat, with a notification.', try: ['“Give me one vocabulary word”, daily at 08:00', 'Today’s headlines in Bengali, every morning'], note: 'Each run uses one message of your daily limit.' },
      workflows: { Icon: Workflow, blurb: 'Several steps in a row', what: 'Chain steps: start from a file, page, chat or text, then summarise, translate, quiz, save or post.', try: ['Template: File → summary → quiz → notify', 'Web page → Bengali summary → knowledge base'], note: 'Every run is listed with each step’s result.' },
      agent: { Icon: Bot, blurb: 'Plans, searches and uses tools', what: 'Agent mode plans the steps, searches, reads and calculates, then writes one answer with sources. Add MCP servers for more tools.', try: ['Add https://mcp.deepwiki.com/mcp, then ask about a GitHub repo'], note: 'You see every step it takes.' },
      connections: { Icon: Plug, blurb: 'Google, Notion and more', what: 'Connect Google (Calendar, Gmail drafts, Drive) and Notion so Lumen can use them when you ask.', try: ['Find a Notion page → Import to knowledge', 'Under a reply with a date: Add to calendar'], note: 'Lumen never sends email; it only saves drafts.' },
    },
  },
  {
    key: 'studio', href: '/studio', name: 'Studio', Icon: Clapperboard,
    blurb: 'Voice, camera and media: live help, recordings, podcasts, videos and pictures.',
    tabs: {
      live: { Icon: Webcam, blurb: 'Talk while you show', what: 'Point your camera or share your screen and talk; Lumen answers out loud as you go.', try: ['Camera on a textbook diagram: “Explain this”', 'Share a tab: “What does this error mean?”'], note: 'Tick “Save the transcript as a chat” to keep it.' },
      recorder: { Icon: Mic, blurb: 'Lectures and meetings to notes', what: 'Record or upload audio; you get a transcript with times, a summary and action items.', try: ['Record 30 seconds explaining Newton’s first law'], note: 'Transcribed in the language that was spoken.' },
      podcast: { Icon: Headphones, blurb: 'Two voices talk it through', what: 'Turns a chat, a PDF or pasted notes into a short two-host audio episode.', try: ['Pick your physics PDF chat, 2 minutes, English'], note: 'Takes about a minute to make.' },
      video: { Icon: MonitorPlay, blurb: 'Summary with timestamps', what: 'A YouTube link or a clip up to 50 MB becomes a summary with chapters you can click.', try: ['A 5–15 minute lecture on YouTube'], note: 'Long videos take longer; you get a notification when it is ready.' },
      pictures: { Icon: ImageIcon, blurb: 'Make pictures from words', what: 'Describe a picture and Lumen makes it. With your own Gemini key you can also edit and combine pictures.', try: ['A cartoon tea stall in Darjeeling at sunrise', 'A watercolour of a yellow taxi in Kolkata rain'], note: 'Without a key, pictures come from Pollinations; only your description is sent.' },
    },
  },
  {
    key: 'india', href: '/india', name: 'For India', Icon: Lamp,
    blurb: 'Government schemes, forms, letters, festivals and farming help.',
    tabs: {
      schemes: { Icon: Landmark, blurb: 'Schemes you may qualify for', what: 'Answer a few questions and see schemes that fit, each with its official link.', try: ['Student, West Bengal, family income ₹2,00,000'], note: 'Always confirm on the official site before applying.' },
      forms: { Icon: FileText, blurb: 'Every field explained', what: 'Photo of a government form → every field explained in your language, with documents to attach.', try: ['A bank account-opening form, explained in বাংলা'], note: 'Lumen never fills in or repeats Aadhaar, PAN or bank numbers.' },
      letters: { Icon: PenLine, blurb: 'Formal letters and RTI', what: 'Leave applications, complaints and RTI requests in the right format, ready to edit and print.', try: ['A leave application to my school principal for 3 days'], note: 'Saved under My letters.' },
      calendar: { Icon: CalendarDays, blurb: 'Festivals, holidays, exams', what: 'Festivals and public holidays for the year with reminders, plus your own exam dates.', try: ['Remind me before Durga Puja', 'Add WBCHSE Physics with its date'], note: 'Tick “Public holidays only” for a shorter list.' },
      farmer: { Icon: Sprout, blurb: 'Weather and mandi prices', what: 'A farm forecast with spraying advice, live mandi prices from data.gov.in, and a crop photo check.', try: ['Weather for Bardhaman', 'Mandi prices: West Bengal, Potato'], note: 'Kisan Call Centre 1800-180-1551 is a free call.' },
    },
  },
  {
    key: 'life', href: '/life', name: 'Life tools', Icon: Compass,
    blurb: 'Money, habits, trips, gifts and medicines, in plain words.',
    tabs: {
      money: { Icon: Wallet, blurb: 'Type it, see the charts', what: 'Type expenses the way you say them; Lumen sorts them into categories and charts your month.', try: ['spent 250 on lunch', 'spent 500 on books'], note: 'Set a monthly budget for a category to see how close you are.' },
      habits: { Icon: CircleCheckBig, blurb: 'Daily check-ins and streaks', what: 'Small daily habits with a tick each day and your streak.', try: ['Read 20 pages', 'Drink 8 glasses of water'], note: 'Small, specific habits are the easiest to keep.' },
      trips: { Icon: Plane, blurb: 'A plan within your budget', what: 'A day-by-day plan with a budget split, and the forecast when the trip is within two weeks.', try: ['Darjeeling from Kolkata, 3 days, ₹15,000'], note: 'Log what you spend against the plan.' },
      gifts: { Icon: Gift, blurb: 'Ideas within a price range', what: 'Gift ideas for a person and occasion, inside the price range you set.', try: ['My sister, birthday, up to ₹1,000'], note: 'Ideas only; Lumen does not buy anything.' },
      medicines: { Icon: Pill, blurb: 'Reminders at the right times', what: 'A reminder for each dose, at the times your doctor gave.', try: ['Paracetamol 500 mg at 08:00 and 20:00'], note: 'Lumen never suggests doses; it reminds you of yours.' },
    },
  },
  {
    key: 'play', href: '/play', name: 'Play', Icon: Gamepad2,
    blurb: 'A daily challenge and leaderboards.',
    about: {
      what: 'One new challenge every day, the same for everyone. Answer well and fast to climb today’s and this week’s boards.',
      try: ['Today’s challenge', 'In a group room: Room games → quiz battle, Antakshari, 20 Questions'],
      note: 'A new challenge every day.',
    },
  },
  {
    key: 'modes', href: '/modes', name: 'Modes', Icon: Star,
    blurb: 'Lumen for children, for elders, and for exam day.',
    tabs: {
      modes: { Icon: LayoutGrid, blurb: 'Pick how Lumen behaves', what: 'Account-wide modes that change how Lumen talks and looks. One at a time.', try: ['Simple mode for a parent', 'Exam-day mode in the week of an exam'], note: 'A mode applies to the whole account until you switch it off.' },
      kids: { Icon: Baby, blurb: 'Safe and friendly for children', what: 'A kids filter, settings locked behind a grown-up PIN, bedtime stories and gentle answers.', try: ['Set a parent PIN, then ask “Why is the sky blue?”'], note: 'Only a grown-up with the PIN can leave kids mode.' },
      stories: { Icon: Moon, blurb: 'Bedtime stories with choices', what: 'A short story told in parts; the child picks what happens next from three choices.', try: ['A story about a tiger who is afraid of the dark'], note: 'Stories are saved under My stories.' },
      simple: { Icon: Accessibility, blurb: 'Big text, voice first', what: 'Bigger text and buttons, a big “Tap and speak” button, short replies read aloud, and scam warnings.', try: ['“How do I send a photo on WhatsApp?”', '“Someone from the bank asked for my OTP”'], note: 'Made for parents and grandparents new to phones.' },
      exam: { Icon: GraduationCap, blurb: 'Countdown, sheet and calm', what: 'A countdown, a checklist, a one-page revision sheet, a reminder an hour before, and chat paused during the exam.', try: ['GRE within the next 7 days; leave home before it starts'], note: 'The exam must be within the next 7 days.' },
    },
  },
  {
    key: 'grow', href: '/grow', name: 'Grow', Icon: Rocket,
    blurb: 'Share personas, put Lumen on a website, use it in a school, or go Pro.',
    tabs: {
      creators: { Icon: Users, blurb: 'Personas made by people', what: 'Publish your own personas and use ones other people made.', try: ['Make a persona in the chat header, then publish it here'], note: 'Published personas appear in the list for everyone.' },
      widgets: { Icon: Code, blurb: 'A chat box for your website', what: 'An embeddable chat that answers visitors with one of your personas and your own documents.', try: ['A widget for a coaching centre, using its brochure PDF'], note: 'Each visitor message uses one of your daily messages.' },
      school: { Icon: School, blurb: 'Seats for a class', what: 'Teachers add a class; students join it. Teachers see how much each student uses Lumen, never their chats.', try: ['I am a teacher → create a class'], note: 'Students’ chats stay private.' },
      plans: { Icon: Crown, blurb: 'Free and Pro', what: 'Compare plans and upgrade to Pro with Razorpay.', try: ['In test mode: card 4111 1111 1111 1111'], note: 'Pro turns on by itself once the payment is confirmed.' },
    },
  },
  {
    key: 'community', href: '/community', name: 'Community', Icon: MessagesSquare,
    blurb: 'Prompts, badges, ideas and what is new.',
    tabs: {
      gallery: { Icon: Sparkles, blurb: 'Prompts people share', what: 'Good prompts shared by people, by category. Upvote the ones that work.', try: ['Upvote a study prompt, then use it in a chat'], note: 'Upvotes decide the order.' },
      badges: { Icon: Award, blurb: 'Your achievements', what: 'Badges for streaks, reviews, rooms and more, earned as you use Lumen.', try: ['Review flashcards three days in a row'], note: 'Earned automatically; nothing to claim.' },
      ideas: { Icon: Lightbulb, blurb: 'Vote on what comes next', what: 'Suggest features and vote on other people’s ideas.', try: ['Suggest one thing you wish Lumen did'], note: 'Ideas are sorted by votes.' },
      news: { Icon: Megaphone, blurb: 'Changes to Lumen', what: 'What changed in Lumen, newest first.', try: ['Read the latest update'], note: 'Newest first.' },
    },
  },
  {
    key: 'trash', href: '/trash', name: 'Trash', Icon: Trash2,
    blurb: 'Deleted chats, kept for 30 days.',
    about: { what: 'Deleted chats wait here for 30 days. Restore one, or delete it for good.', try: ['Delete a test chat, then restore it'], note: 'After 30 days they are removed automatically.' },
  },
];

export const area = (key) => AREAS.find((a) => a.key === key);
