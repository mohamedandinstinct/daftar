# IA

تطبيق ويب صغير (PWA) بيتثبّت على الشاشة الرئيسية من Safari.

- ملاحظات بتتحفظ على الجهاز نفسه: النصوص في localStorage والصور في IndexedDB
- تصدير نسخة كاملة (ملاحظات + صور) في ملف JSON واسترجاعها على جهاز تاني
- تعديل ملاحظة محفوظة (نص وصور) من غير ما تتمسح
- شغال أوفلاين عن طريق service worker، ولو الصفحة مش متخزنة بيظهر «مفيش نت» مش الرئيسية
- إشعارات Web Push عن طريق Worker على Cloudflare
- واجهة عربية RTL، وضع standalone بدون شريط المتصفح

الملفات: `index.html` · `notes.html` · `btc.html` · `game.html` · `history.html` · `offline.html` · `sw.js` · `app.js` · `shell.js` · `push.js` · `manifest.webmanifest` · `icons/`

- `game.html` + `game.js`: لعبة الديناصور (زي لعبة أوفلاين كروم) — أيقونتها في الصفحة الرئيسية

## الاختبارات

```
node --test tests/*.test.mjs
```

- `tests/sw.test.mjs`: الرجوع الأوفلاين في الـservice worker وتجديد الاشتراك (`pushsubscriptionchange`)
- `tests/app.test.mjs`: فحوصات ساكنة بتمنع رجوع العيوب اللي اتصلحت (الصور المكررة، كسر عنوان الإشعار، حالة البيتكوين، التصدير والاسترجاع، تعديل الملاحظة، حماية السجل)
