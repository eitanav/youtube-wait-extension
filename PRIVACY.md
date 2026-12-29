# Privacy policy: YouTube Wait

**Last updated: December 29, 2026**

YouTube Wait does not collect, send or share any data. Everything it saves stays in your browser, on your device. It makes no network requests of its own, and has no ads, analytics or crash reporting.

## What is saved in your browser

- **Your settings:** language, mode, reasons and times, limits, schedule, your own lines, and the videos or playlists you marked as always open.
- **Daily totals, for up to two years:** time spent on YouTube and in which hours, how many times you went in or turned back, how many videos and Shorts you opened, which reason you picked, and whether you said a visit was worth it.
- **Your current visit:** the reason, when it ends, what you typed about what you're looking for, and the IDs of the videos opened during it, so each counts once. The next visit replaces it.
- **Things you choose to keep:** videos saved for later and notes in the notebook, with the video's title and link.
- **Your lock and contract, if you set them:** the password itself is never saved, only a salted one-way hash (PBKDF2). A contract keeps your text and the signature you drew.
- **Achievements** and your stone-skipping record.

Apart from what is listed here, there is no list of the videos you watch. Version 1 kept the addresses of your last 200 entries; newer versions delete them when they are installed.

If you type something in "Looking for something specific?", it becomes a normal YouTube search.

## What it can see

It runs only on `youtube.com` pages. There it reads the page address and title, whether the page is showing, and the player's state and position, to decide whether to pause, count time and place your notes. It does not read comments, messages or your account.

If you turn on "Cleaner YouTube", it hides or changes parts of the page and can switch off YouTube's autoplay toggle.

## Permissions

| Permission | Why |
|---|---|
| Access to `youtube.com` | Show the pause, end the visit on time, count viewing time, hide parts of the page if you ask, and notice when the last YouTube tab closes |
| `storage` | Save your settings and totals in the browser |
| `alarms` | Update the minutes left on the icon and the focus timer |
| `contextMenus` | "Save for later" when you right-click a YouTube link. It sees only the link you clicked |
| `notifications` (optional) | Only if you turn on focus timer notifications. Chrome asks you first |

## Your control

In the settings, under General and backup, you can download a copy of your data, restore it, or delete your stats. Saved videos and notes can be removed one by one. Removing the extension deletes everything.

## Contact

Open an issue at [github.com/eitanav/youtube-wait-extension/issues](https://github.com/eitanav/youtube-wait-extension/issues). Changes to this policy are visible in the repository's history.
