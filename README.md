<p align="center">
  <img src="stageplayer-brand/logo/logo-horizontal-on-light@2x.png#gh-light-mode-only" alt="StagePlayer" width="420">
  <img src="stageplayer-brand/logo/logo-horizontal-on-dark@2x.png#gh-dark-mode-only" alt="StagePlayer" width="420">
</p>

<p align="center">
  <b>A simple music and sound player for musical theatre rehearsals.</b><br>
  Windows&nbsp;Â·&nbsp;macOS (Apple Silicon)&nbsp;Â·&nbsp;
  <a href="https://github.com/finbom/StagePlayer/releases/latest">Download</a>
</p>

# StagePlayer

Build a playlist of MP3 and WAV files, add a cue and a note to each one, and run the whole show with
the **Space** bar.

| Platform | Supported | Download |
| --- | --- | --- |
| **Windows** 10 and 11 (64-bit) | âœ… | Installer or portable `.exe` |
| **macOS** on Apple Silicon (M1 or newer) | âœ… | `.dmg` |
| macOS on Intel | âŒ | â€” |

The same show file works on both Windows and macOS. Copy the show folder between computers and
carry on rehearsing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/stageplayer-dark.png">
  <img src="docs/images/stageplayer-light.png" alt="StagePlayer playing cue Q4 of a show, with the playlist of cues, cue texts and comments, and the details of the selected cue on the right">
</picture>

*Q4 is playing. When it ends, the next cue is selected, ready to start with Space.*

## Features

- **Big Play/Pause, Stop and Next buttons**, and the whole show runs from the keyboard:
  **Space** plays the next cue, **Esc** stops.
- **Auto-advance:** when a cue ends or is stopped, the next one is selected and ready.
- **A cue, a cue text and a comment for every entry**, e.g. *Q12 Â· "After Anna: Who could that
  be?" p. 9 Â· Fade under dialogue*.
- **Big elapsed and remaining time**, and a progress bar you can click or drag; â† / â†’ jump 5 s.
- **Per-cue volume**, and an optional fade-out when stopping.
- **Live volume and Duck:** turn the music down under dialogue and back up, with a click, the
  D key, number keys or the mouse wheel, without reaching for the mixing desk.
- **Drag and drop** MP3 and WAV files or whole folders from Explorer or Finder; reorder by dragging.
- **Your own columns:** choose which columns to show, drag to move them and to change their width.
- **Show files that travel:** relative paths, Windows â†” macOS, missing files found automatically or
  relinked all at once.
- **Package Show:** copy all audio into one folder, numbered in running order, with a cue sheet in
  Excel or CSV.
- **Check for Updates** from the menu, with a verified download.
- **Undo/redo, crash recovery, light and dark mode**, and it keeps the computer awake during a show.

## Download and install

Get the latest version from the [**Releases**](https://github.com/finbom/StagePlayer/releases/latest) page.

| File | For |
| --- | --- |
| `StagePlayer-x.y.z-Windows-Installer.exe` | Windows: installer (no administrator rights needed). **Recommended**: starts fastest and updates from the menu |
| `StagePlayer-x.y.z-Windows-Portable.exe` | Windows: runs without installing, e.g. from a USB stick (slower to start) |
| `StagePlayer-x.y.z-macOS-AppleSilicon.dmg` | macOS on Apple Silicon (M1 or newer) |
| `SHA256SUMS.txt` | Checksums to [verify the download](#verify-the-download-optional) |

> **Why do I get a warning?** StagePlayer is free, open-source software and its files are not (yet)
> signed by a certificate that Windows and macOS recognise (see
> [Code signing policy](#code-signing-policy)). The warning means "unknown publisher", not that
> something is wrong. You only need to confirm it the first time you start a new version.

### Windows

1. Download `StagePlayer-x.y.z-Windows-Installer.exe` (or the portable version) and double-click it.
2. A blue window says **"Windows protected your PC"**.
3. Click **More info** (the small link under the text).
4. Click **Run anyway**.

**There is no "Run anyway" button?** Close the window, right-click the downloaded file, choose
**Properties**, tick **Unblock** at the bottom of the **General** tab, click **OK** and start it again.

**Windows 11 says "Smart App Control blocked an app"?** Smart App Control does not allow unsigned
programs and has no "run anyway". Wait for a signed version of StagePlayer, or ask whoever manages
the computer.

### macOS

macOS on Apple Silicon only runs signed apps. The StagePlayer app is ad-hoc signed (signed, but not
by a developer registered with Apple), so macOS asks you to confirm it once.

1. Open `StagePlayer-x.y.z-macOS-AppleSilicon.dmg` and drag **StagePlayer** to **Applications**.
2. Open **StagePlayer** from Applications. macOS says **"StagePlayer" Not Opened** (Apple could not
   verify it). Click **Done**. Do *not* click Move to Trash.
3. Open **System Settings â†’ Privacy & Security** and scroll down to **Security**. Next to the message
   about StagePlayer, click **Open Anyway**, then confirm with your password or Touch ID.
4. StagePlayer starts. From now on it opens normally.

**Alternative, using Terminal** (also fixes the message *"StagePlayer is damaged and can't be
opened"*). This removes the "downloaded from the internet" mark from the app:

```sh
xattr -dr com.apple.quarantine /Applications/StagePlayer.app
```

### Verify the download (optional)

Each release includes `SHA256SUMS.txt` with a checksum for every file. If the checksum of your
download matches, the file is exactly the one that GitHub Actions built from this repository.

Windows (PowerShell):

```powershell
Get-FileHash "$env:USERPROFILE\Downloads\StagePlayer-0.5.0-.exe" -Algorithm SHA256
```

macOS (Terminal):

```sh
shasum -a 256 ~/Downloads/StagePlayer-0.5.0-.dmg
```

Compare the result with the line for that file in `SHA256SUMS.txt` (upper or lower case does not
matter).

## Running a rehearsal

| Key | Action |
| --- | --- |
| **Space** | Play the selected entry. If it is already playing: pause. Paused: resume. |
| **Esc** | Stop. Cuts immediately by default; a fade-out can be chosen in Playback â€º Stop Fade Time. During a fade, press again to silence everything immediately (also **Shift+Esc**). |
| **â†“ / â†‘** | Select the next / previous entry (the **Next** button does the same as â†“). |
| **â† / â†’** | Back / forward 5 seconds. With nothing playing, this cues the selected entry at that point. |
| **F2** or **Enter** (Mac: **Return**) | Edit the cue and comment of the selected entry. **Esc** leaves the text field. |

On a Mac, use **âŒ˜** wherever this README says **Ctrl**, and **âŒ«** to remove an entry.
**Help â€º Keyboard Shortcuts** lists every shortcut for your system.

With the two default options in the **Playback** menu:

- **Auto-Advance on Entry End** â€” when an entry plays to the end, the next one is selected.
- **Auto-Advance on Stop** â€” when you stop an entry, the next one is selected.

So a whole show runs with just Space (and Esc to cut a track early). If you have already selected
another entry yourself, StagePlayer leaves your selection alone.

Starting a new entry while another is playing stops the old one, using the same Stop Fade Time
(cut by default).

## Volume during a scene

The **Volume** block at the top right is a fader for whatever is playing, on top of each cue's own
volume. Use it to bring music down under dialogue and back up again, for example when you are not
sitting at the mixing desk.

<img src="docs/images/volume-ducked.png" alt="The playback area with the volume block lit up in amber: Volume 30 %, Ducked" width="900">

- **Drag the slider** to set the volume. The number turns amber when the volume is below 100 %.
- **Duck** fades the music down to the duck level (30 % unless you change it) and the block lights
  up in amber. Click again to fade back up.
- When a **new cue starts**, the volume goes back to 100 % (can be switched off).

Extra ways to control it, all **off** until you switch them on in **Playback › Volume Control**:

| Option | What it does |
| --- | --- |
| **Number keys 1–0** | 1 = 10 %, 2 = 20 % … 9 = 90 %, 0 = 100 % |
| **Mouse wheel over the top area** | Up / down 5 % per notch. Over the playlist the wheel still scrolls. |
| **D key** | Duck / unduck, same as the button |

In the same menu:

- **Duck Level:** 10–50 %.
- **Volume Fade Time:** how quickly number keys, the mouse wheel and Duck change the volume,
  from instant to 2 seconds. A short fade (0.5 s) sounds like a fader being pulled, not a cut.
- **Back to 100 % When a New Cue Starts.**

The percentages follow the ear: 50 % sounds about half as loud, and 10 % is quiet but not silent.
A large "Volume 50 %" message confirms each change from a key or the wheel.

## Building the playlist

- Drag MP3/WAV files or whole folders from Explorer or Finder onto the window. A blue line shows where they will
  be inserted. Use **File â€º Import Audio Filesâ€¦** (Ctrl+I) as an alternative.
- Reorder by dragging rows, with **Move Up / Move Down** on the toolbar, or with **Ctrl+â†‘ / Ctrl+â†“**.
- Each entry has a **Cue** (e.g. Q12), **Cue text** (when to play it, e.g. a line from the script), a
  free **Comment** and a **Cue volume** adjustment.
- **Rename an audio file** without leaving StagePlayer: select the entry and click **Rename…** next to
  the file name in the panel on the right (or **Edit › Rename Audio File…**). Type the new name and
  press **Enter** (Esc cancels); the extension stays the same. The file is renamed on disk, every
  entry that uses it is updated, and the show is marked **Unsaved changes**: save it to keep the new
  name. If the file cannot be renamed (no permission, in use by another program, the name is taken),
  StagePlayer says why and nothing changes. Other shows that use the same file will need
  **Locate File…** afterwards.
- **Columns:** right-click the column headings (or use **View â€º Columns**) to show or hide columns:
  #, Cue, File, Cue text, Comment, Length, Volume and Folder. Drag a heading to move the column, and
  drag the edge between two headings to change the width (double-click the edge to reset it).
  **Reset Columns** restores the default layout. The layout is remembered for all shows. Clicking a
  heading never sorts the list, so the running order stays as you made it.
- **Undo / Redo** with Ctrl+Z / Ctrl+Y.

## Show files

Shows are saved as `.stageshow` files (readable JSON). A show file contains everything needed to
restore the show: the playlist order, cues, cue texts, comments, volumes, the auto-advance and fade
settings, and the selected entry.

Audio files are stored **relative to the show file**. Keep the audio in the same folder as the show
(or a subfolder) and you can copy the whole folder to another computer, also **between Windows and
macOS**. File names with Ã¥, Ã¤, Ã¶ and other accented letters work on both.

When a show is opened and a file is not where it used to be, StagePlayer looks for a file with the
same name in the show's folder and its subfolders.

If a file still can't be found, its entry turns red. Select it and click **Locate Fileâ€¦**.
StagePlayer then works out where the other missing files have most likely moved, for example to
the same folder structure on a USB stick, and asks once whether to update all those links too.

If the app is closed unexpectedly with unsaved changes, it offers to restore them the next time it
starts.

## Packaging a show

**File â€º Package Showâ€¦** (Ctrl+Shift+P) copies all audio files of the show into one folder, for
example on a USB stick, to hand over or to rehearse on another computer. Your original audio files
and your show are never changed.

<img src="docs/images/package-show.png" alt="The Package Show dialog with destination folder, options for show file, numbering and cue sheets, and a summary of what will be copied" width="720">

Options:

- **Create a show file that uses the copied files.** It is saved in the same folder as the audio,
  so the folder works on its own, on Windows and macOS.
- **Number the files in running order.** Adds `001 `, `002 `, `003 ` â€¦ in front of each file name,
  so the files sort in the order they are played. The names themselves are kept. A file used twice
  in the show gets a copy for each place, and a missing file leaves a gap in the numbers.
- **Cue sheet as Excel (.xlsx)** and/or **as CSV**. Columns: #, Cue, File, Cue text, Comment,
  Length, Volume. The Excel file prints in landscape with the headings on every page. The CSV is
  made to open correctly in Excel with Ã¥, Ã¤ and Ã¶, also with Swedish settings.

Missing audio files are skipped (and listed). If files with the same names are already in the
folder, the dialog says so before anything is replaced.

## Updates

**Help â€º Check for Updatesâ€¦** (macOS: **StagePlayer â€º Check for Updatesâ€¦**) asks GitHub whether a
newer version has been released. If there is one, StagePlayer can download it for you. The download
is checked against the SHA256 checksum published with the release before it is used; a file that
does not match is deleted.

- **Windows (installed):** choose **Download and Install**, then **Install Now**. StagePlayer closes
  (asking to save first if needed) and the installer updates the existing installation and starts
  the new version. Settings and recent shows are kept. If the installation needs administrator
  rights, Windows asks for permission. **Later** keeps the downloaded installer for next time.
- **Windows (portable):** the new portable `.exe` is saved in your **Downloads** folder. Use it
  instead of the old one.
- **macOS:** the new `.dmg` is saved in **Downloads** and opened. Drag StagePlayer to
  **Applications** and choose **Replace**. macOS may ask you to confirm the app again the first time
  (see [macOS](#macos)).

**Release Notes** opens the release page on GitHub instead.

## Development

Requires Node.js 22 or newer.

```sh
npm install
npm start           # build and run
npm run typecheck
npm test            # show file format, cross-platform paths, relinking
npm run smoke       # starts the app and drives it (after npm run build)
npm run dist:win    # Windows: installer + portable .exe in release/
npm run dist:mac    # macOS (on a Mac): .dmg for Apple Silicon in release/
```

Project layout:

```
src/main/       Electron main process: window, menu, dialogs, show files, crash recovery
src/preload/    The small, explicit bridge between the UI and the main process
src/renderer/   The UI (plain TypeScript + HTML/CSS) and the audio engine (Web Audio API)
src/shared/     Types shared by all of the above
stageplayer-brand/  Logo and icon assets (see its README); the build copies what the app needs
```

GitHub Actions builds, tests and smoke-tests the app on Windows and on an Apple Silicon Mac for every
push. The smoke test screenshots are attached to each run. To publish a release, push a tag such as
`v0.2.0`. The workflow then attaches the Windows and Mac files to a draft release.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

Windows releases are built from this repository by GitHub Actions and signed through SignPath.
Every signing request is approved manually. (Code signing is being set up; releases published
before approval are unsigned.)

Team roles:

- Committers and reviewers: [finbom](https://github.com/finbom)
- Approvers: [finbom](https://github.com/finbom)

Contributions from anyone else (pull requests) are reviewed by a committer before they are merged.

## Privacy

This program will not transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it.

StagePlayer works offline. Its only network connection is **Check for Updates**, and only when you
choose it: it then asks GitHub (`api.github.com`) for the latest release and, if you choose to,
downloads the new version from GitHub. No information about you or your shows is sent. Shows, settings and recently used files are stored only on your own computer.

## License

[MIT](LICENSE), covering both the source code and the logo and icon files in `stageplayer-brand/`.
