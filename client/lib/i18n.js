// Phase P: the app's own words in English, Bengali and Hindi (Settings → General → App language).
// Replies already follow the person's language; this is for the buttons, menus and pages around
// them. Covered: the sidebar, message box, command palette, chat selection, trash, status page,
// Settings tab names and the main chat-menu items. A missing word falls back to English.
import { useAuth } from './auth';

export const UI_LANGUAGES = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];

const D = {
  en: {
    'sidebar.newChat': '+ New chat', 'sidebar.search': 'Search chats…', 'sidebar.allCategories': 'All categories', 'sidebar.allTags': 'All tags',
    'sidebar.archived': '📦 Archived', 'sidebar.empty': 'No chats yet. Ask Lumen anything to start one.', 'sidebar.emptyArchived': 'No archived chats.',
    'sidebar.emptyFilter': 'No chats match this filter.', 'sidebar.messagesToday': 'Messages today', 'sidebar.logout': 'Log out', 'sidebar.select': 'Select',
    'sidebar.trash': 'Trash',
    'bulk.selected': '{n} selected', 'bulk.archive': 'Archive', 'bulk.unarchive': 'Unarchive', 'bulk.move': 'Move to…', 'bulk.tag': 'Tag…', 'bulk.export': 'Export',
    'bulk.delete': 'Delete', 'bulk.cancel': 'Cancel', 'bulk.all': 'All', 'bulk.confirmDelete': 'Move {n} chats to the trash? You can restore them for 30 days.',
    'composer.placeholder': 'Message Lumen…', 'composer.send': 'Send',
    'palette.placeholder': 'Type a command or a chat name…', 'palette.nothing': 'Nothing matches.', 'palette.chats': 'Chats', 'palette.search': 'Search',
    'palette.searchMessages': 'Search all messages for', 'palette.actions': 'Actions', 'palette.go': 'Go to', 'palette.settings': 'Settings',
    'cmd.newChat': 'New chat', 'cmd.newTemporary': 'New temporary chat', 'cmd.select': 'Select chats…', 'cmd.split': 'Open a second chat side by side',
    'cmd.closeSplit': 'Close the side-by-side chat', 'cmd.theme': 'Switch light / dark', 'cmd.shortcuts': 'Keyboard shortcuts', 'cmd.signOut': 'Log out',
    'cmd.archived': 'Show archived chats', 'cmd.allChats': 'Show all chats',
    'page.brain': 'Second brain: ask my past chats', 'page.automations': 'Automations: schedules, workflows, agent', 'page.studio': 'Studio: live camera, recorder, podcasts, video', 'page.india': 'For India: schemes, forms, RTI letters, farmer', 'page.life': 'Life: money, habits, trips, gifts, medicines', 'page.play': 'Play: daily challenge and leaderboards', 'page.modes': 'Modes: kids, simple (elders), exam day', 'page.grow': 'Grow: creator personas, website widget, school, Pro', 'page.learn': 'Learn', 'page.time': 'Memory & time', 'page.community': 'Community', 'page.saved': 'Saved messages', 'page.trash': 'Trash',
    'page.status': 'Service status', 'page.admin': 'Admin dashboard',
    'trash.title': '🗑 Trash', 'trash.intro': 'Deleted chats stay here for 30 days, then they are removed for good.', 'trash.empty': 'The trash is empty.',
    'trash.restore': 'Restore', 'trash.forever': 'Delete forever', 'trash.emptyAll': 'Empty trash', 'trash.goneOn': 'removed on {date}',
    'trash.confirmForever': 'Delete “{title}” forever? This cannot be undone.', 'trash.confirmEmpty': 'Delete all {n} chats in the trash forever?', 'back': '← Back to chats',
    'status.title': 'Lumen status', 'status.ok': 'Everything is working', 'status.degraded': 'Working, but AI replies are limited', 'status.down': 'Lumen is having trouble',
    'status.uptime': 'Last 24 hours', 'status.days': 'Last 7 days', 'status.reply': 'Typical reply time right now', 'status.since': 'Running since',
    'settings.general': 'General', 'settings.profile': 'Profile', 'settings.data': 'Your data', 'settings.chat': 'Chat & formats', 'settings.appearance': 'Appearance', 'settings.accessibility': 'Accessibility', 'settings.security': 'Security',
    'settings.family': 'Family & class', 'settings.earn': 'Earn messages', 'settings.voice': 'Voice', 'settings.personas': 'Personas', 'settings.memory': 'Memory',
    'settings.prompts': 'Prompts', 'settings.notifications': 'Notifications', 'settings.aikey': 'AI key', 'settings.developers': 'Developers',
    'settings.title': 'Settings', 'settings.appLanguage': 'App language', 'settings.appLanguageHint': 'The language of buttons and menus. Replies follow the language you write in.',
    'chat.splitHint': 'Pick a chat for this side', 'chat.closeSplit': 'Close side-by-side',
  },
  bn: {
    'sidebar.newChat': '+ নতুন চ্যাট', 'sidebar.search': 'চ্যাট খুঁজুন…', 'sidebar.allCategories': 'সব বিভাগ', 'sidebar.allTags': 'সব ট্যাগ',
    'sidebar.archived': '📦 আর্কাইভ', 'sidebar.empty': 'এখনও কোনো চ্যাট নেই। শুরু করতে Lumen-কে যা খুশি জিজ্ঞেস করুন।', 'sidebar.emptyArchived': 'কোনো আর্কাইভ করা চ্যাট নেই।',
    'sidebar.emptyFilter': 'এই ফিল্টারে কোনো চ্যাট নেই।', 'sidebar.messagesToday': 'আজকের মেসেজ', 'sidebar.logout': 'লগ আউট', 'sidebar.select': 'বাছুন',
    'sidebar.trash': 'ট্র্যাশ',
    'bulk.selected': '{n}টি বাছা হয়েছে', 'bulk.archive': 'আর্কাইভ', 'bulk.unarchive': 'আর্কাইভ থেকে ফেরান', 'bulk.move': 'সরান…', 'bulk.tag': 'ট্যাগ…', 'bulk.export': 'এক্সপোর্ট',
    'bulk.delete': 'মুছুন', 'bulk.cancel': 'বাতিল', 'bulk.all': 'সব', 'bulk.confirmDelete': '{n}টি চ্যাট ট্র্যাশে পাঠাবেন? ৩০ দিন পর্যন্ত ফেরানো যাবে।',
    'composer.placeholder': 'Lumen-কে লিখুন…', 'composer.send': 'পাঠান',
    'palette.placeholder': 'একটি কমান্ড বা চ্যাটের নাম লিখুন…', 'palette.nothing': 'কিছু মিলল না।', 'palette.chats': 'চ্যাট', 'palette.search': 'খোঁজ',
    'palette.searchMessages': 'সব মেসেজে খুঁজুন', 'palette.actions': 'কাজ', 'palette.go': 'যান', 'palette.settings': 'সেটিংস',
    'cmd.newChat': 'নতুন চ্যাট', 'cmd.newTemporary': 'নতুন অস্থায়ী চ্যাট', 'cmd.select': 'চ্যাট বাছুন…', 'cmd.split': 'পাশাপাশি আরেকটি চ্যাট খুলুন',
    'cmd.closeSplit': 'পাশের চ্যাটটি বন্ধ করুন', 'cmd.theme': 'আলো / অন্ধকার বদলান', 'cmd.shortcuts': 'কীবোর্ড শর্টকাট', 'cmd.signOut': 'লগ আউট',
    'cmd.archived': 'আর্কাইভ করা চ্যাট দেখুন', 'cmd.allChats': 'সব চ্যাট দেখুন',
    'page.brain': 'সেকেন্ড ব্রেন: পুরনো চ্যাটে জিজ্ঞেস করুন', 'page.automations': 'অটোমেশন: সময়সূচি, ওয়ার্কফ্লো, এজেন্ট', 'page.studio': 'স্টুডিও: লাইভ ক্যামেরা, রেকর্ডার, পডকাস্ট, ভিডিও', 'page.india': 'ভারতের জন্য: প্রকল্প, ফর্ম, RTI চিঠি, কৃষক', 'page.life': 'জীবন: খরচ, অভ্যাস, ভ্রমণ, উপহার, ওষুধ', 'page.play': 'খেলা: আজকের ধাঁধা ও লিডারবোর্ড', 'page.modes': 'মোড: শিশু, সহজ (বয়স্কদের জন্য), পরীক্ষার দিন', 'page.grow': 'বাড়ো: পারসোনা গ্যালারি, ওয়েবসাইট উইজেট, স্কুল, প্রো', 'page.learn': 'শেখা', 'page.time': 'স্মৃতি ও সময়', 'page.community': 'কমিউনিটি', 'page.saved': 'সেভ করা মেসেজ', 'page.trash': 'ট্র্যাশ',
    'page.status': 'পরিষেবার অবস্থা', 'page.admin': 'অ্যাডমিন ড্যাশবোর্ড',
    'trash.title': '🗑 ট্র্যাশ', 'trash.intro': 'মুছে ফেলা চ্যাট এখানে ৩০ দিন থাকে, তারপর চিরতরে মুছে যায়।', 'trash.empty': 'ট্র্যাশ খালি।',
    'trash.restore': 'ফেরান', 'trash.forever': 'চিরতরে মুছুন', 'trash.emptyAll': 'ট্র্যাশ খালি করুন', 'trash.goneOn': '{date} তারিখে মুছে যাবে',
    'trash.confirmForever': '“{title}” চিরতরে মুছবেন? এটা আর ফেরানো যাবে না।', 'trash.confirmEmpty': 'ট্র্যাশের সব {n}টি চ্যাট চিরতরে মুছবেন?', 'back': '← চ্যাটে ফিরুন',
    'status.title': 'Lumen-এর অবস্থা', 'status.ok': 'সব ঠিকঠাক চলছে', 'status.degraded': 'চলছে, তবে AI উত্তর সীমিত', 'status.down': 'Lumen-এ সমস্যা হচ্ছে',
    'status.uptime': 'গত ২৪ ঘণ্টা', 'status.days': 'গত ৭ দিন', 'status.reply': 'এখন উত্তর আসতে সাধারণত লাগছে', 'status.since': 'চালু আছে',
    'settings.general': 'সাধারণ', 'settings.profile': 'প্রোফাইল', 'settings.data': 'আপনার তথ্য', 'settings.chat': 'চ্যাট ও ফরম্যাট', 'settings.appearance': 'চেহারা', 'settings.accessibility': 'সহজ ব্যবহার', 'settings.security': 'নিরাপত্তা',
    'settings.family': 'পরিবার ও ক্লাস', 'settings.earn': 'মেসেজ অর্জন', 'settings.voice': 'কণ্ঠস্বর', 'settings.personas': 'পারসোনা', 'settings.memory': 'স্মৃতি',
    'settings.prompts': 'প্রম্পট', 'settings.notifications': 'নোটিফিকেশন', 'settings.aikey': 'AI কী', 'settings.developers': 'ডেভেলপার',
    'settings.title': 'সেটিংস', 'settings.appLanguage': 'অ্যাপের ভাষা', 'settings.appLanguageHint': 'বোতাম ও মেনুর ভাষা। উত্তর আসে আপনি যে ভাষায় লেখেন সেই ভাষায়।',
    'chat.splitHint': 'এই পাশের জন্য একটি চ্যাট বাছুন', 'chat.closeSplit': 'পাশাপাশি দেখা বন্ধ করুন',
  },
  hi: {
    'sidebar.newChat': '+ नई चैट', 'sidebar.search': 'चैट खोजें…', 'sidebar.allCategories': 'सभी श्रेणियाँ', 'sidebar.allTags': 'सभी टैग',
    'sidebar.archived': '📦 संग्रह', 'sidebar.empty': 'अभी कोई चैट नहीं। शुरू करने के लिए Lumen से कुछ भी पूछें।', 'sidebar.emptyArchived': 'कोई संग्रहित चैट नहीं।',
    'sidebar.emptyFilter': 'इस फ़िल्टर से कोई चैट नहीं मिली।', 'sidebar.messagesToday': 'आज के संदेश', 'sidebar.logout': 'लॉग आउट', 'sidebar.select': 'चुनें',
    'sidebar.trash': 'कूड़ादान',
    'bulk.selected': '{n} चुनी गईं', 'bulk.archive': 'संग्रहित करें', 'bulk.unarchive': 'संग्रह से निकालें', 'bulk.move': 'ले जाएँ…', 'bulk.tag': 'टैग…', 'bulk.export': 'एक्सपोर्ट',
    'bulk.delete': 'हटाएँ', 'bulk.cancel': 'रद्द करें', 'bulk.all': 'सभी', 'bulk.confirmDelete': '{n} चैट कूड़ेदान में भेजें? 30 दिन तक वापस ला सकते हैं।',
    'composer.placeholder': 'Lumen को संदेश लिखें…', 'composer.send': 'भेजें',
    'palette.placeholder': 'कोई कमांड या चैट का नाम लिखें…', 'palette.nothing': 'कुछ नहीं मिला।', 'palette.chats': 'चैट', 'palette.search': 'खोज',
    'palette.searchMessages': 'सभी संदेशों में खोजें', 'palette.actions': 'काम', 'palette.go': 'जाएँ', 'palette.settings': 'सेटिंग्स',
    'cmd.newChat': 'नई चैट', 'cmd.newTemporary': 'नई अस्थायी चैट', 'cmd.select': 'चैट चुनें…', 'cmd.split': 'दूसरी चैट साथ-साथ खोलें',
    'cmd.closeSplit': 'साथ वाली चैट बंद करें', 'cmd.theme': 'लाइट / डार्क बदलें', 'cmd.shortcuts': 'कीबोर्ड शॉर्टकट', 'cmd.signOut': 'लॉग आउट',
    'cmd.archived': 'संग्रहित चैट दिखाएँ', 'cmd.allChats': 'सभी चैट दिखाएँ',
    'page.brain': 'सेकंड ब्रेन: पुरानी चैट से पूछें', 'page.automations': 'ऑटोमेशन: शेड्यूल, वर्कफ़्लो, एजेंट', 'page.studio': 'स्टूडियो: लाइव कैमरा, रिकॉर्डर, पॉडकास्ट, वीडियो', 'page.india': 'भारत के लिए: योजनाएँ, फ़ॉर्म, RTI पत्र, किसान', 'page.life': 'जीवन: खर्च, आदतें, यात्रा, उपहार, दवाइयाँ', 'page.play': 'खेल: आज की पहेली और लीडरबोर्ड', 'page.modes': 'मोड: बच्चे, आसान (बुज़ुर्गों के लिए), परीक्षा का दिन', 'page.grow': 'बढ़ें: पर्सोना गैलरी, वेबसाइट विजेट, स्कूल, प्रो', 'page.learn': 'सीखें', 'page.time': 'याद और समय', 'page.community': 'समुदाय', 'page.saved': 'सहेजे संदेश', 'page.trash': 'कूड़ादान',
    'page.status': 'सेवा की स्थिति', 'page.admin': 'एडमिन डैशबोर्ड',
    'trash.title': '🗑 कूड़ादान', 'trash.intro': 'हटाई गई चैट यहाँ 30 दिन रहती हैं, फिर हमेशा के लिए हट जाती हैं।', 'trash.empty': 'कूड़ादान खाली है।',
    'trash.restore': 'वापस लाएँ', 'trash.forever': 'हमेशा के लिए हटाएँ', 'trash.emptyAll': 'कूड़ादान खाली करें', 'trash.goneOn': '{date} को हट जाएगी',
    'trash.confirmForever': '“{title}” हमेशा के लिए हटाएँ? यह वापस नहीं आएगी।', 'trash.confirmEmpty': 'कूड़ेदान की सभी {n} चैट हमेशा के लिए हटाएँ?', 'back': '← चैट पर वापस',
    'status.title': 'Lumen की स्थिति', 'status.ok': 'सब ठीक चल रहा है', 'status.degraded': 'चल रहा है, पर AI जवाब सीमित हैं', 'status.down': 'Lumen में दिक्कत है',
    'status.uptime': 'पिछले 24 घंटे', 'status.days': 'पिछले 7 दिन', 'status.reply': 'अभी जवाब आने में आम तौर पर लगता है', 'status.since': 'चालू है',
    'settings.general': 'सामान्य', 'settings.profile': 'प्रोफ़ाइल', 'settings.data': 'आपका डेटा', 'settings.chat': 'चैट और फ़ॉर्मैट', 'settings.appearance': 'रूप-रंग', 'settings.accessibility': 'सुगमता', 'settings.security': 'सुरक्षा',
    'settings.family': 'परिवार और कक्षा', 'settings.earn': 'संदेश कमाएँ', 'settings.voice': 'आवाज़', 'settings.personas': 'पर्सोना', 'settings.memory': 'याद',
    'settings.prompts': 'प्रॉम्प्ट', 'settings.notifications': 'सूचनाएँ', 'settings.aikey': 'AI कुंजी', 'settings.developers': 'डेवलपर',
    'settings.title': 'सेटिंग्स', 'settings.appLanguage': 'ऐप की भाषा', 'settings.appLanguageHint': 'बटनों और मेन्यू की भाषा। जवाब उसी भाषा में आते हैं जिसमें आप लिखते हैं।',
    'chat.splitHint': 'इस तरफ़ के लिए एक चैट चुनें', 'chat.closeSplit': 'साथ-साथ देखना बंद करें',
  },
};

export function t(lang, key, vars = {}) {
  const text = D[lang]?.[key] ?? D.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

// The signed-in person's app language and a translator bound to it.
export function useT() {
  const { user } = useAuth();
  const lang = user?.settings?.uiLanguage ?? 'en';
  return { lang, t: (key, vars) => t(lang, key, vars) };
}

export const __dictionaries = D;
