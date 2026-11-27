# Mac and Windows desktop behavior

[Install](desktop.md) · [Türkçe](../tr/desktop-parity.md)

Both shells load the same production React build and local Node/SQLite server. Library, templates, generation, Enhance, Brainstorm, area masks, progress, comparison and preview do not have a separate Windows implementation.

| Workflow | Mac | Windows |
| --- | --- | --- |
| Generate | Command + Enter | Ctrl + Enter |
| Enhance | Command + Shift + E | Ctrl + Shift + E |
| Simple Brainstorm | Command + Shift + S | Ctrl + Shift + S |
| YouTube Brainstorm | Command + Shift + Y | Ctrl + Shift + Y |
| Search gallery | Command + K | Ctrl + K |
| Copy / paste / select all | Command + C / V / A | Ctrl + C / V / A |
| Undo text | Command + Z | Ctrl + Z |
| Redo text | Command + Shift + Z | Ctrl + Y / Ctrl + Shift + Z (native editor) |
| Restore removed reference outside text fields | Command + Z | Ctrl + Z |
| Viewer navigation / dismiss | Left / Right / Escape | Left / Right / Escape |
| Viewer details | Shift + B | Shift + B |
| New selection layer | Shift + draw | Shift + draw |
| Provider keys | Command + comma | Ctrl + comma or File menu |
| Window fullscreen | Control + Command + F | F11 (F11 or Esc to exit) |
| Image zoom / fit | + / − / 0 | + / − / 0 |

Text paste stays in the focused native editor, preserving Turkish characters, line breaks and `@` reference syntax. Image paste reads the browser's image items or file collection, then goes through the same reference upload path. Clipboard access is requested by an actual paste; no background clipboard reader is installed. Copying a file's path as text does not upload the file. Use the upload button if an application does not provide clipboard image data.

Library records and original media are saved locally, including grouped People and templates. Preview URLs are refreshed after restarting the random-port local server. Video previews support byte ranges. Image previews preserve the file's aspect ratio; original-image viewing, source/edit comparison and download use the shared gallery code.

Native differences remain intentional: macOS uses AppKit/WKWebView, Keychain and signed Sparkle updates. Windows uses WinForms/WebView2, Credential Manager and a manual GitHub download update. The Windows zip includes .NET, Node and the image codec; it needs the Microsoft WebView2 Runtime. Neither desktop app syncs to another computer or the hosted gallery automatically.

## Desktop and web capabilities

The hosted web workspace uses the same React workspace. Image generation and area editing, video generation, Enhance, Brainstorm, YouTube research/preview, Library (People, references and templates), gallery, recreate and variation flows share the same interface. Web records live in the account's Supabase database and private media storage; desktop files do not transfer automatically.

| Capability | Desktop | Hosted web workspace |
| --- | --- | --- |
| Image, video, edit, Enhance, Brainstorm, YouTube and Library | Yes | Yes; provider credentials and server setup required |
| Provider keys | macOS Keychain or Windows Credential Manager | Encrypted account vault on the server or administrator workspace keys |
| Model provider preferences | Saved in the local workspace | Saved to the account and synced across devices |
| GPT Image 2.5 Codex / ChatGPT plan | Local Codex CLI sign-in | Unavailable; use an OpenAI API key on web |
| Media and Library data | Files and SQLite on this computer | Private cloud Storage and database; no shared desktop gallery |
| Meta Instagram scheduling | Unavailable | Schedule posts, Reels and Stories to one or more accounts; automatic publishing rules per connected professional account |
| Shareable folders and multi-user access | Unavailable | Available; the workspace owner manages access |

A web deployment does not run the desktop binary in a browser: it needs cloud database, storage, API functions and queue configuration. The [web deployment guide](deploy.md) covers each setup step.

### Transfer a desktop workspace to web

In the desktop app, choose **AI settings → Workspace transfer → Export workspace archive** to package completed gallery items, folders, templates, saved references and People records with their media. In the web workspace, use the same **AI settings → Workspace transfer** section to import the archive. Provider routing preferences transfer too; the Codex/ChatGPT plan route is excluded because it is unavailable on web. Archives are limited to 1.5 GB; unfinished generations, provider keys and Meta account connections are excluded. Configure credentials separately in each destination workspace. Import saves records in sequence; if an error leaves a partial import, select the same archive again to continue.

## Verification

Shared tests exercise clipboard fallback/duplicate handling, shell messages, Library persistence, thumbnail/source URL refresh, query and storage boundaries, video ranges and durable jobs. Mac and Windows CI run the packaged server through a synthetic image generation and area edit, checking every pixel outside the selection. The provider is mocked; these checks make no paid requests. Windows also tests an isolated Credential Manager entry and removal. Both Mac architectures are built in CI.

Compilation and these integration checks do not substitute for interactive clipboard, file-picker, keyboard, media playback and display-scaling tests on a physical Windows session. The release verification file records this limitation. Test these workflows with your own non-sensitive samples before adopting a new community build.

Both shells remember the normal window position and size. Saved bounds are clamped to a connected display after a monitor is removed. Fullscreen and maximized modes are not restored. macOS startup has the same 30-second readiness deadline as Windows; failure stops the child server and leaves saved files intact.
