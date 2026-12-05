# Derpibooru Favorites Downloader

A Tampermonkey userscript for Chrome that automatically saves the original image or video when you favorite a post on Derpibooru. You can favorite posts right from the main page and find the files in `Downloads/Derpibooru` when Chrome uses its default download location. The script also adds a **⬇ Full** button to download a file on demand.

## Install

1. Install Tampermonkey in Chrome. In Chrome's extension details for Tampermonkey, enable **Allow User Scripts** if prompted.
2. Open [derpibooru-favorites-downloader.user.js](derpibooru-favorites-downloader.user.js), copy its contents into a new Tampermonkey script, and save it.
3. In Tampermonkey, set [Download Mode to Browser API](https://www.tampermonkey.net/faq.php#Q302) and grant download permission. Sign in to Derpibooru and click the star on a post.

## Gyazo demo

![Gyazo recording of the downloader on Derpibooru](media/gyazo-demo.gif)

[Open the original Gyazo video (MP4)](media/gyazo-demo.mp4)
