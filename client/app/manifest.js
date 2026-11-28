// Web app manifest: makes Lumen installable on phones and desktops (Add to Home screen / Install).
export default function manifest() {
  return {
    name: 'Lumen',
    short_name: 'Lumen',
    description: 'An AI chat assistant that remembers you, reads your PDFs and chats in your language.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#141210',
    theme_color: '#141210',
    // Phase P: Lumen appears in the phone's share menu (text, links and images).
    share_target: {
      action: '/share-target', method: 'POST', enctype: 'multipart/form-data',
      params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'image', accept: ['image/*'] }] },
    },
    // Phase Y: right-click the installed app (taskbar, Start menu, phone launcher) for these.
    shortcuts: [
      { name: 'New chat', short_name: 'New chat', url: '/', icons: [{ src: '/pwa-icon/96', sizes: '96x96', type: 'image/png' }] },
      { name: 'Saved messages', short_name: 'Saved', url: '/saved', icons: [{ src: '/pwa-icon/96', sizes: '96x96', type: 'image/png' }] },
    ],
    icons: [
      { src: '/pwa-icon/192', sizes: '192x192', type: 'image/png' },
      { src: '/pwa-icon/512', sizes: '512x512', type: 'image/png' },
      { src: '/pwa-icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
