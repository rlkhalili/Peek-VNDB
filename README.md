# Peek VNDB

An unofficial Chrome extension for the long-standing visual novel database website [VNDB](https://vndb.org). I wanted find this old VN that I can't remember anything about except the art (even that was a whispy memory), but trying to do it like that on the site alone was a slog.

So, I wanted to be able to browse through the art in broad passes, based on company/staff/etc. but the site doesn't really let you do that easily (especially when looking through via staff). This was to solve that problem: hover over a title for a quick view, enter big picture mode via that popup and browse through individual screenshots, or see them all together in detail, and browse through the next and previous titles. (Also added a way to expose list buttons as one-click shortcuts, which is off theme, but still...)

## Features

- Hover popup: When you pause on a title link, a little pop-up will show you a grid of all its little screenshots. Move the pointer into the box, scroll through the screenshots, click one to enlarge it. 

![Hovering over Homestuck in a VNDB list opens a popup with its five screenshots](images/hover-popup.png)

- One-at-a-time view: A large full-screen view of a single screenshot, and a strip of thumbnails along the bottom. Scroll to zoom, click to close, and the arrow keys or dragging with your mouse lets you browse. 

![One Homestuck screenshot shown large, with a strip of thumbnails below it](images/single-view.png)

- Grid view: Every screenshot at once arranged to best fit your screen for size.

![All five Homestuck screenshots arranged in a grid that fills the screen](images/grid-view.png)
- Moving between titles: The previous and next titles on the page are up in the top bar of both big views, so you can just keep going through a whole list (or some company's entire catalog) without closing out each time.
- Staff page filter: Staff pages don't let you narrow anything down, so I added little checkboxes above the credits for artist/composer/writer/etc. Tick the ones you want and it'll only show the entries where they had that role.
- Quick check markers: Links to titles, or any hoverable title, show a small indicator with their number of screenshots. Titles with none have a dotted underline. 
- Add to your list: If you're logged in, you can add titles to your VNDB list right from the popup or the big views. Wishlist gets its own button by default, but you can pick other ones in the settings, your own labels included.

## Installing

Not in the Chrome Web Store yet so it's a manual install:

1. Click Code > Download ZIP and unzip it somewhere permanent.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click Load unpacked and choose the `extension` folder inside it.

To update, replace the files, click the reload arrow on the extension's card,
and refresh any open VNDB tabs.

If you installed it before the `extension` folder existed, remove the old copy from `chrome://extensions` and delete its files, then follow the steps above. Your settings will go back to their defaults.

## License

[MIT](LICENSE)