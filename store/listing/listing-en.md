# Segirt browser extension: English store text

## Name
Segirt

## Short description (Chrome limit: 132 characters)
Send downloads, videos, Google Drive / MEGA files and torrents from your browser to the Segirt download manager on Windows.

(123 characters. The `extDescription` string in the package says the same thing in the extension's own words.)

## Long description

The Segirt extension hands browser downloads to the Segirt app running on your computer. Segirt is a multi-connection, resumable download manager for Windows. The extension does not download anything by itself; the Segirt app must be installed.

What it does:
- Takes over downloads that start in the browser. The browser download stays paused until Segirt has accepted the job. If Segirt is closed, cannot take the job or refuses it, the download simply continues in the browser from where it was.
- Adds "Download with Segirt" to the right-click menu: link, selected link text, video or audio, video on the page, everything on the page.
- Shows a download button on video pages of YouTube, Reddit, Instagram, X, TikTok, Vimeo and similar sites. You can pick the quality and container (MP4 and others) and see the estimated size per quality.
- Sends files from Google Drive, MEGA and similar sites, `magnet:` links and torrents to Segirt.
- For files that need a login, and only if the setting is on, passes that site's cookies to the local Segirt app. You can turn this off.
- Exceptions by domain, file type and minimum size. Pause the takeover for 15 minutes, 1 hour or until you turn it back on.
- Starts the Segirt app in the background when you send a download while it is closed (Native Messaging).

Privacy: the extension sends the download address, that site's cookies and the referring page address only to the Segirt app on this computer (127.0.0.1). Segirt has no server, account, ads or analytics. The first time a browser connects, Segirt asks for your approval in its own window. A browser that was not approved cannot add downloads.

Requirements: the Segirt app on Windows 11, from https://emirhankiziloglu.com/en/segirt or the Microsoft Store. Segirt is open source under GPL-3.0-or-later (https://github.com/segirt/segirt).

Segirt is a fork of Multron Download Manager and is not affiliated with Multron Community.

## Single purpose (Chrome "Single purpose" field)
The single purpose of this extension is to send download requests from the browser (files, video, audio, torrent and magnet links) to the Segirt download manager app running on the same computer.

## Category
- Chrome Web Store: Productivity
- Edge Add-ons: Productivity
- AMO: Download Management

## Keywords / tags
download manager, downloader, video downloader, torrent, magnet, segirt, Google Drive, MEGA, multi-connection, resume downloads

AMO tags (max 10): download manager, downloads, video downloader, torrent, magnet, segirt, windows

## Reviewer notes (Chrome "Test instructions", Edge "Notes for certification", AMO "Notes to reviewer")

The extension cannot send downloads without the Segirt app on the same computer. To test:

1. Install Segirt on Windows 11 x64: https://emirhankiziloglu.com/en/segirt (Setup.exe, no admin rights needed. If unsigned, SmartScreen may show "More info, Run anyway"). Start Segirt.
2. Install the extension in the browser. Click its toolbar icon and press "Connect" (this is also tried automatically right after install).
3. In the Segirt window, approve the "Connect this browser?" prompt. This is a one-time pairing. Without approval the extension cannot add downloads.
4. Click any download link (for example a .zip or .pdf), or right-click a link and choose "Download link with Segirt". The download appears in Segirt's list.
5. On a video site (for example a YouTube video) use the page button or the extension panel. For video downloads Segirt fetches yt-dlp/ffmpeg itself on first use (Settings, Tools).

All network traffic of the extension goes to 127.0.0.1:6871 (Segirt). The only exception: on video sites it makes a cookie-less request to the site's own oEmbed address to show a title (see permissions-and-data.md). No account or password is needed. The Native Messaging host (`com.segirt.downloadmanager`) only starts the Segirt app when it is closed and does nothing else.
