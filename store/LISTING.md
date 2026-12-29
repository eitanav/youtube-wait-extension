# Chrome Web Store: updating the existing item

This is an update to the item that is already public (ID `egpgamliiciddmnkkoonnmoipckibhag`, version 1.2). Don't create a new item.

1. Open the [developer dashboard](https://chrome.google.com/webstore/devconsole) and choose the item.
2. Package → Upload new package → `dist/wait-3.0.0.zip` (made by `npm run zip`; it leaves out the `key` line, which belongs only to local installs).
3. Replace the store listing text and images with the ones below.
4. Fill in the Privacy tab again. The permissions changed.
5. Submit for review.

The name stays "YouTube Wait - Mindful Browsing". People who already have version 1.2 keep their data, and Chrome won't turn the extension off for approval: version 3 shows one permission warning where 1.2 showed two.

## Detailed description, English

Most visits to YouTube aren't a decision. YouTube Wait makes them one.

Before a video or the home page opens, you say why you came and take a quiet moment. Then you choose: go in, or go back to what you were doing. If you go in, the visit ends when you planned.

BEFORE YOU GO IN
• Every reason has its own wait. Urgent for work? 3 seconds and you're in. Just killing time? 20.
• Sit still by a lake, breathe, hold a button, type a sentence or solve an exercise.
• Go straight to search and skip the home page, or save the video for later.

DURING THE VISIT
• See the minutes left. When time is up the video stops, and you can finish it, extend, or pick a new reason.
• A notebook that remembers the exact time in the video. Good for lectures.

LIMITS THAT HOLD
• Daily goal, hard limit, visits per day, weekly schedule and a focus timer.
• Lock the settings with a password, or sign a contract with yourself. Making things stricter is always allowed.

A CLEANER YOUTUBE
• Hide Shorts, recommendations, comments and more. Turn off autoplay.

HONEST NUMBERS
• When, how long and what for. A weekly report you can share as an image.
• Every day within your goal adds a duckling to your lake.

Uploads, YouTube Studio, account settings and links that leave YouTube are never paused.

Everything stays in your browser. No account, no ads, no tracking. English and Hebrew.

YouTube Wait is an independent project and is not affiliated with YouTube or Google.

## Detailed description, Hebrew

רוב הכניסות ליוטיוב הן לא החלטה. YouTube Wait הופך אותן להחלטה.

לפני שנפתח סרטון או דף הבית בוחרים למה באתם, ולוקחים רגע של שקט. אז מחליטים: להיכנס, או לחזור למה שהיה קודם. אם נכנסים, הביקור נגמר בזמן שקבעתם.

לפני הכניסה
• לכל סיבה המתנה משלה. דחוף לעבודה? 3 שניות ואתם בפנים. סתם לבזבז זמן? 20.
• לשבת בשקט ליד אגם, לנשום, להחזיק כפתור, להקליד משפט או לפתור תרגיל.
• לקפוץ ישר לחיפוש בלי דף הבית, או לשמור את הסרטון לאחר כך.

בזמן הביקור
• רואים כמה דקות נשארו. בסוף הסרטון נעצר, ואפשר לסיים אותו, להאריך או לבחור סיבה חדשה.
• מחברת שזוכרת את הזמן המדויק בסרטון. טובה להרצאות.

גבולות שמחזיקים
• יעד יומי, מגבלה קשיחה, מספר כניסות, לוח שבועי וטיימר פוקוס.
• נעילת ההגדרות בסיסמה, או חוזה חתום עם עצמכם. להחמיר אפשר תמיד.

יוטיוב נקי
• הסתרת Shorts, המלצות, תגובות ועוד. כיבוי ניגון אוטומטי.

מספרים כנים
• מתי, כמה ובשביל מה. דוח שבועי שאפשר לשתף כתמונה.
• כל יום ביעד מוסיף ברווזון לאגם שלכם.

העלאת סרטונים, YouTube Studio, הגדרות החשבון וקישורים שיוצאים מיוטיוב אף פעם לא נעצרים.

הכול נשאר בדפדפן. בלי חשבון, בלי פרסומות ובלי מעקב. בעברית ובאנגלית.

YouTube Wait הוא פרויקט עצמאי ואינו קשור ל־YouTube או ל־Google.

## Privacy tab

**Single purpose:** Helps people use YouTube on purpose, by adding a short pause before they enter, ending the visit when they planned, and keeping the limits they set.

**Host permission (youtube.com):** Needed to show the pause before YouTube viewing pages, stop the video when the visit ends, measure viewing time locally, keep the user's notes with the time in the video, and hide page elements the user chose to hide. The extension runs on no other site.

**storage:** Saves the user's settings, daily totals, notes and saved videos in the browser.

**alarms:** Updates the minutes left on the toolbar icon, ends visits and changes focus timer rounds.

**contextMenus:** Adds "Save for later" to the right-click menu of YouTube video links.

**notifications (optional):** Tells the user when a focus round or break ends. Requested only when the user turns this on.

**Remote code:** No.

**Data usage:** The extension sends nothing off the device. Check the form's own definitions before ticking a category, then certify the three statements.

**Privacy policy URL:** https://github.com/eitanav/youtube-wait-extension/blob/main/PRIVACY.md (merge version 3 first, so the page matches)

## Images

| Field | File |
|---|---|
| Store icon, 128×128 | `icons/icon128.png` |
| Screenshots, 1280×800, English | `store/screenshot-en-*.png` |
| Screenshots, 1280×800, Hebrew | `store/screenshot-he-*.png` |
| Small promo tile, 440×280 | `store/promo-small-440x280.png` |
| Marquee, 1400×560 | `store/promo-marquee-1400x560.png` |

The numbers in the stats and lake screenshots are sample data.
