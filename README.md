# dsh-repo-atelier

English | [中文](README.zh.md)

Repo Atelier brings version control to DeepSeek Harness in a session's `VCS` tab and a full-width workbench.
Use either view to inspect working changes, syntax-highlighted diffs, and commit history
with a lane graph for both **Git** and **Jujutsu** repositories.
In Git, you can check out, rename, delete, or push a branch, merge it into the current branch,
rebase the current branch onto another, check out or delete a remote branch, merge or pull it into the current branch,
delete or push a tag, tag a commit, branch from it, check it out, cherry-pick, revert, drop, merge,
rebase, or reset to it, stash changes and apply, recover, or drop a stash, or sync with the upstream.
The panel itself is Repo Atelier (`@miorin/repo-atelier`); this plugin hosts it in DSH.
This plugin was published as `@miorin/dsh-vcs-panel` up to 0.1.7.

## Screenshots

English docs show the English interface; [README.zh.md](README.zh.md) shows the Chinese interface.

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-en-dark.png">
<img width="800" alt="Git commit graph and the selected commit’s inline diff"
src="docs/assets/screenshots/main-en-light.png"> </picture>

**Sidebar guide entry**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-en-dark.png"> <img
width="318" alt="Version control entry on the sidebar guide" src="docs/assets/screenshots/entry-en-light.png">
</picture>

## Features

- **In the Sidebar.** The panel lives in a `VCS` tab beside files and terminals, with a card on the Sidebar guide.
  The tab title pairs a branch icon with the active branch, working copy, repository,
  or layout view (with full details on hover).
  The Turn banner and the shortcut open the same tab.
  The panel reads left to right in two columns, **Repositories** and **History**,
  each headed by its name over a row of its actions; one layout button at the top right chooses the columns.
  A narrow Sidebar shows one column at a time, and **History only** gives history and its diffs the full width.
- **Open the repository in an app or built-in terminal.** On a single-repository timeline,
  the History title row beside the layout menu offers **Open in…** (a split button and menu
  that opens the repository root in Finder/file manager, an editor, a Git client, or an external terminal,
  sharing DSH's default app choice in both the Sidebar and the workbench) and, in the session Sidebar,
  **Open terminal here** (opening a built-in DSH terminal tab at that repository root).
- **Workspace tabs.** Open **VCS workbench** in the left sidebar for a full-width view outside a conversation.
  Use `+` to choose a workspace or `Esc` to cancel.
  See [Atelier](../../packages/dsh-atelier/DESIGN.md) for navigation.
  Within the same browser session, each workspace keeps its reading position across tab switches and page reloads.
  You can hide the left sidebar entry on the plugin detail page.
- **Move between the Sidebar and the workbench.** Open the layout menu at the top right
  and choose the diagonal arrow (`↖` from the Sidebar, `↘` from the workbench).
  From the Sidebar, it activates or opens the session's workspace tab and keeps tiled view if active.
  From the workbench, it opens a session's `VCS` tab in the active workspace and exits tiled view.
  Both directions carry over the repository, selection, open files, and reading position.
  Each view keeps its own layout and Repositories width.
- **Timeline & lane graph.** Browse working changes and topological commit history together,
  with branches, bookmarks, and tags.
  Each commit takes one line, with its author's initials where the author changes.
  Turn on **Author pictures from the web** in the **Rendering** menu to see their pictures instead.
  It is off by default because it sends author emails or commit IDs to GitHub, GitLab, or Gravatar.
  Click a row to open its changes below it, with the lanes running on beside them; the open row adds its ID,
  author, and exact time; click it again, or press `←` or `Esc`, to close them.
  The timeline shows one repository at a time, named in the History header.
- **Repositories and switching.** The Repositories column lists every repository's branches, detached checkouts,
  and stashes, each counted against its own trunk and colored by what needs attention: unsaved changes,
  commits only this machine has, divergence, falling behind, merged, stashed, or an operation in progress.
  Click a repository to read its timeline, even while its pointers are still loading, or click a pointer to jump to it.
  The gear in the Repositories header opens **Manage repositories**, where you preview
  and add a folder of repositories or register a specific nested repository.
  Repositories with both `.git` and `.jj` use Jujutsu.
  **View Git** opens a read-only view.
  **Load limit** there caps how many repositories the panel reads (50 by default, up to 500 or no limit).
  The panel stores shared discovery rules as relative paths in `.kanon/repositories.json` under the session directory
  or the active workspace root, and stores Repo Atelier's batch scope and concurrency in `.dsh/repo-atelier.json`,
  so both views share these settings across restarts when they use the same directory.
  Use **Scan for unlisted repositories** in **Manage repositories** to look for additional repositories there.
  Add the results you want to the draft, then save to update discovery.
- **Tiled repositories.** **Tile repositories** in the layout menu (`T`) gives the Repositories column the whole panel
  to lay every repository out as a column of pointers, ordered by attention or by folder;
  `1`–`7` step through one state, the focused pointer's card offers its usual next actions,
  and `Enter` opens it in the timeline.
- **All repositories.** The pinned row at the top of the Repositories column turns the timeline
  into one read-only history of every repository, grouped by day.
  The same commit message landing in several repositories within half an hour folds into one row,
  and a repository's commits less than 45 minutes apart fold into one burst of work; expand either in place.
  Select a row to read its changes below it, and press `o`, double-click it, or use the repository button
  at the row's end to open the same commit or stash in its own repository, where the menus act on it.
- **Worktrees on one graph.** One combined branch and worktree menu in the History header manages Git worktrees
  (or Jujutsu workspaces), local branches, and the **Commits** range (**All** by default,
  or **HEAD** / **Selected**); narrowing the range shows one compact filter indicator inside the button.
  The session worktree is selected by default; a single protected Git worktree collapses
  to a compact **Worktrees + New** row above the local branches.
  Git shows a changes row for each selected worktree; Jujutsu marks each selected working-copy commit with `name@`.
  Checking a worktree leaves the session directory and checkouts in place.
- **Create and remove working copies.** Use **+ New** in the menu's worktrees section
  to create a Git worktree or Jujutsu workspace.
  A destination such as `../topic` creates a checkout beside the current repository.
  Git can create a branch, check out an available local branch, or detach `HEAD`.
  Jujutsu creates a working-copy commit on the chosen parent revision.
  Use a row's **…** menu to remove an eligible Git worktree while keeping its branch.
  Jujutsu can detach the workspace and any colocated Git worktree while keeping the working files,
  or remove the directory on versions that support `jj workspace remove`.
- **Inline change tree.** Browse changed files as a collapsible list, or expand any file to read its diff
  in place with sticky headers, unified or split view, and line wrapping (on by default).
  Gap rows between hunks reveal unchanged lines 20 at a time or all at once, and each node keeps what you expanded.
  **Whole file** in the **Rendering** menu shows open files in full with changes marked in place.
  In unified view, a line with only a few words changed is drawn once, with the old text struck through beside the new;
  larger rewrites stay on two lines, and you can choose always one line or always two.
  The display preferences (whole file, split view, line wrap, rewritten lines, keep cursor in view,
  merged staging) apply to every commit, so they live in one **Rendering** menu above the timeline,
  in the same place as when a file is open.
- **Open any file.** The change tree lists only what the step changed.
  Double-click a diff line, press `f`, or click **Open** on a file's header to open the whole file at that line.
  **Files** at the end of the open row, or `/`, finds any other file of that version by its tree or its name.
  Changed lines are marked beside their numbers, and clicking a mark returns to that change.
  The file takes the place of the whole History column; `Esc` returns to the changes with their folds,
  scroll position, and cursor as you left them.
- **Edit in place.** Text files of the current working tree are editable as soon as they open;
  `⌘S` / `Ctrl+S` writes the file on disk without staging it.
  Unsaved text stays as a draft, marked `●`, while you switch files or commits or reload the page.
  If an agent or an editor changes the file meanwhile, compare the two texts, keep yours, or load the one on disk.
  Files in history, in other worktrees, in conflict, or over 512 KB are read-only.
- **Read one file in another version.** With a file open, choose another pointer of its repository in Repositories:
  the panel shows the file as it is there and stays at the same code.
  To follow it through History, press `Esc`, move, and press `f` again.
- **Git & Jujutsu native.** Shows staged and unstaged groups (untracked items marked `U`,
  new additions `A`) and ahead/behind in Git.
  The visible panel follows local Git changes and updates status and history independently.
  Jujutsu shows change IDs and bookmarks. When only the session's own colocated workspace is selected,
  opening the sidebar checks it and records disk changes in `@` when safe.
  If the check fails or the panel receives a working tree change notification,
  choose **View recorded @** to keep reading.
  In either view, select only the workspace at the repository entry path to update `@` manually.
  Choose **Record disk changes in @** in the prompt or History menu and confirm.
  **View Git** lets you inspect staged changes. **Back to Jujutsu** leaves `@` unchanged.
  **Refresh** and the end of an Agent turn leave the recorded `@` unchanged in a colocated workspace.
  Other Jujutsu workspaces still snapshot on manual refresh or after a turn with changes.
- **Operation history.** Click the clock by the repository name or select a commit
  and choose **Show related operations** from the History menu.
  Both the sidebar and the workbench can compare operations and preview past graphs.
  In the sidebar, select only the session checkout and right-click an entry to preview recovery.
  Git can create a branch or move an unoccupied local branch.
  Jujutsu offers undo, redo, revert and restore.
  Click **+** beside a revision in a past Jujutsu graph to create a bookmark.
- **Jujutsu changes.** In the sidebar or global workbench, open a repository and select only its entry workspace.
  This works even when the session is in a parent folder or the workbench has no session.
  Use the History header to start a child of the current `@`.
  From a history row or its details, start a child of that version, edit its multiline description,
  resume editing the original change, or create a merge change.
  Resuming edits moves `@` to the original change.
  Subsequent file edits become part of it at the next snapshot.
  You can also start a merge from a local bookmark or tag menu.
  The new `@` has the previous `@` and the selected version as parents and retains any conflicts.
- **Jujutsu revision actions.** Right-click a revision, press `Shift+F10` on its row, or use its row or detail menu.
  You can still copy IDs while the workspace updates.
  If the revision was replaced, locate it again.
  To run these actions, select only the entry workspace and review the impact before confirming.
  - **Duplicate change** creates a copy with the same parents.
    **Revert change** creates a child of `@` that reverses the selected change.
    Both leave `@` in place.
  - Insert an empty change before or after the selected revision to start editing the new change as `@`.
  - **Rebase** moves only the selected revision (`-r`) by default.
    You can choose to move its descendants too (`-s`).
  - **Squash into another change** moves the edits into the destination you choose and removes the source change.
  - **Split change** keeps edits to the checked files in the original change and puts the rest in a new child.
  - **Abandon change** deletes its local bookmarks by default.
    You can move them to the parents instead.
- **Jujutsu bookmarks and tags.** Open the repository in either view.
  Open a history row's menu or its details to create a local bookmark or tag at that version,
  or advance a local bookmark to it.
  You can keep several Jujutsu workspaces selected or view only another workspace
  if the action leaves every working copy in place and preserves what other workspaces can rewrite.
  With only the entry workspace selected, eligible local bookmarks also offer **Advance bookmark to @…**
  in **Bookmarks and tags**.
- **Git staging.** Point at or focus a row to show its command in the staging column at the left edge:
  `+` stages a row under **Unstaged**, and `−` unstages a row under **Staged**.
  A half-filled dot marks a file that has changes in both groups; its command stages the remaining changes
  from **Unstaged** or unstages all staged changes from **Staged**.
  Folder and group rows stage or unstage every file below them in one step,
  including untracked folders, and one undo restores them.
  Press `s` to stage or `u` to unstage the row under the cursor.
  Expand a supported text diff to stage or unstage an individual addition or deletion directly
  from its checkbox in either layout, or use the checkbox in a hunk header for the whole hunk;
  a mixed hunk checkbox stages its remaining changes.
  Staging is available when only the repository's default Git worktree is selected.
  It updates the index and preserves working file contents.
  Use **Merge staged and unstaged changes** in the **Rendering** menu to switch between the default merged view (one row
  per file) and separate Staged/Unstaged groups, where each file and folder in the merged view shows a checkbox:
  empty for unstaged, a check for staged, and a dash for partially staged.
  In the merged view, clicking a dash stages the remaining changes,
  and the file’s **…** menu can unstage all staged changes.
- **Undo and redo staging.** Use the curved arrows at the end of the open working-tree row to undo
  or redo whole-file and selected-line staging actions made in the panel.
  Hover or focus an arrow to see the file and scope.
  If the affected index entries or `HEAD` have changed, the panel keeps the current changes and reports the conflict.
  A new staging action after undo clears redo history.
  Restarting DSH clears the history.
- **Turn banner & shortcut.** The banner shows the branch (or `@`), file count and `+` / `−` line totals.
  “Edits outside version control” and “Edits outside the workspace” appear on separate cards for direct review.
  The first group covers recorded edits that the owning worktree ignores.
  Other untracked files stay in the banner.
  The banner excludes both groups and disappears when no other edits remain.
  The recorder may miss ignored edits made only through shell commands.
  Click the banner to open the graph for the repository changed that turn,
  or choose among matching repositories in the Repositories column.
  Open the Sidebar tab from anywhere with `⌘⇧G` / `Ctrl+Shift+G`, and press it again to slide back to the conversation.
- **Remote fetch & sync context menu.** While the VCS tab is in the focused window,
  the idle current Git repository checks its remote every three minutes.
  Opening the Repositories column or tiles checks only a few visible repositories.
  Background fetch never prompts.
  Every **Sync** control (in the History header, each Git repository row, the batch sync in the Repositories header,
  each tiled column header, and a tiled pointer's card) opens a context menu on right-click
  or `Shift+F10` with **Fetch** (useful too for remotes needing a credential helper or custom SSH config),
  **Pull (fast-forward)**, **Pull (rebase)** (aborting automatically on conflict),
  and **Push** (including publishing a branch with no upstream when a single or default push remote is configured).
- **One-click sync.** The button beside the Git branch shows ahead/behind counts;
  clicking it fetches the upstream, then fast-forwards or pushes.
  A diverged branch, a fast-forward that would overwrite local edits, or a branch without an upstream is left untouched
  with a note on what to do next (while right-clicking still offers **Fetch** and **Push**).
  Every Git repository row in the Repositories column and every column header in the tiled view carry the same button
  for its checked-out branch, so you can sync, fetch, pull, or push in place.
  In the Repositories header, the batch sync button shows the total commits to push and pull,
  and both left-click sync and the right-click batch menu operate across eligible repositories regardless
  of search or filters.
- **Branch switching.** The branch name opens the repository's local branches; picking one checks it out.
  Only local branches are listed—no implicit remote-tracking branches;
  remote branches are checked out explicitly from their history badges.
  Git refuses when local changes would be overwritten, so nothing is stashed, discarded, or forced.
- **Branch actions.** Right-click the current branch, any branch in the list, a branch badge in the history timeline,
  or click/activate a branch badge in the open row (or press `Shift+F10` on the branch control) for checkout,
  rename, delete, merge into the current branch, rebase the current branch onto it, and push.
  The checked-out branch offers rename and push only (with `Push` disabled and explained
  when no upstream is configured).
  Rename, delete, merge, and rebase state what will happen before they run; an unmerged delete needs a second,
  explicit confirmation; a conflicting merge or rebase is aborted and leaves the branch unchanged.
  Push sends exactly the named branch to its configured upstream and never forces.
- **Remote branch actions.** Right-click a remote branch badge in history or click/activate it
  in the open row (such as `origin/topic`, or the `origin` part of `main│origin`) for Checkout Branch,
  Delete Remote Branch, Merge into current branch, and Pull into current branch.
  Checkout asks for the local name, creates a branch that tracks the remote, and checks it out;
  when a local branch with that name already exists (and is not checked out in another worktree),
  it also offers an option to fast-forward that branch to the remote branch instead.
  Delete removes the branch on its remote after confirmation and drops the stale tracking ref.
  Merge and pull use the same conflict-abort rules as local merges;
  pull fetches the named remote branch first, then merges it.
  Merge and pull are omitted on a detached HEAD.
- **Git tag actions.** Right-click a tag badge in the history timeline or click/activate it
  in the open row for `Delete Tag…` and `Push Tag…`.
  Delete removes only the local tag and states that a remote copy stays;
  push sends exactly that tag to a chosen configured remote and never forces,
  so a tag already on the remote with a different object is refused rather than moved.
  The push dialog loads the repository's remotes and says so when there are none.
- **Git commit actions.** Right-click a commit row (or focus it and press `Shift+F10`) for Add Tag,
  Create Branch (with an option to check it out immediately), Checkout, Cherry Pick, Revert, Drop,
  Merge into current branch, Rebase current branch on this Commit, and Reset current branch to this Commit.
  In Git, **Check Out in New Worktree…** opens the worktree form with the commit as a detached HEAD.
  Every history write opens a dialog that names the commit and what will change;
  a conflict aborts the operation and restores the branch.
  Actions known from loaded history to be inapplicable on or off the current branch are pruned automatically,
  and Drop is further checked on the Host; Reset chooses Soft, Mixed, or Hard,
  and only Hard discards staged and unstaged changes.
  Timeline rows summarize more than three refs with `+N`, while the open row makes its refs clickable
  and lists the rest below.
- **Stashes.** **Stash Changes…** at the end of the open working-tree row stashes every change,
  untracked files included by default.
  Each stash appears in the timeline just above the commit it was made on;
  select it to read its changes against that base.
  Right-click a stash row (or press `Shift+F10`), its badge in the open row, or its pointer in the Repositories column
  to Apply (optionally restoring the staged state and dropping the stash afterwards), Create Branch from Stash, or Drop.
  Before applying, the Host checks that the stash applies cleanly; a conflict,
  unstaged changes it would overwrite, or untracked files already in place leave everything untouched,
  and a conflicting stash can be recovered on a new branch at its base instead.
- **Working files, local branches, and upstream changes stay explicit.** Operations on them start from a worktree,
  staging, sync, branch, remote-branch, tag, commit, or stash action.
  In Git, the panel aborts a conflicting merge, pull, pick, revert, drop,
  or rebase and skips a stash that would conflict.
  Pushes and remote deletions never force anything.
  Jujutsu may also snapshot the working copy when creating a child or merge change,
  editing an original change, or updating a description.
  If the snapshot changes `@`, review it before trying again.
  Follows DSH themes and all 8 UI languages, and loads large histories and diffs on demand.

## Keyboard

| Keys | Action |
| --- | --- |
| `⌘⇧G` / `Ctrl+Shift+G` | Open the `VCS` tab in the right Sidebar, or collapse the Sidebar when it is showing (rebind in **Settings → Shortcuts**) |
| `⌥⌘W` / `Ctrl+Alt+W` | Close the active workspace tab with focus in the workbench. Rebind **Close active VCS workspace tab** on Desktop or **Close current page or window** on the Web. Linux Web starts unbound. |
| `⌥⌘R` / `Ctrl+Alt+R` | Refresh the active workspace with focus in the workbench, like **Refresh** in the History `⋯` menu, which shows the key in effect. Rebind **Refresh active VCS workspace tab** on Desktop or **Refresh current page** on the Web. macOS and Linux Web start unbound. |
| `←` `→`, `Home` `End`, `Delete` | With a workspace tab focused, switch to the previous or next tab, jump to the first or last tab, or close the focused tab |
| `↑` `↓`, `Enter` | Move through the workspace chooser and open a workspace. In the filter field, `Enter` opens the first match. |
| `Esc` | Close the temporary **Choose workspace** tab and return to the previous workspace. |
| `↑` `↓` or `j` `k` | Move through commits, or one stop at a time through tree rows and the hunk headers, lines, and gap rows of open diffs (returns to commit header at row 0) |
| `Shift+↑` `↓` or `J` `K`, `PageUp` `PageDown` | Move almost a page: the view scrolls and the cursor moves as far, keeping its place on screen |
| `[` / `]` | Jump to the previous / next hunk header across files |
| `s` / `u` | Stage or unstage the file, folder, group, hunk, or line under the cursor in a Git working tree |
| `v` | Start a line range at the cursor: `j` `k` extend it by a line, `[` `]` to a hunk edge, `J` `K` by a page, `s` / `u` write it, `v` / `Esc` clear it; dragging or `Shift+Click` in the line numbers starts the same range |
| `Tab`, `↑` `↓`, `Space` | Tab to a diff staging checkbox, use `↑` / `↓` to move between diff checkboxes, and press `Space` to stage or unstage. |
| `Home` `End` | Jump to the ends of the timeline or change tree |
| `←` `→` or `h` `l` | Open the selected row and enter its change tree, expand a tree row, or step into an open file's diff; `←` / `h` steps back out: the open file, the tree, the timeline row, then Repositories |
| `Enter`, `Space`, `Esc` | Fold/expand the focused row, expand a whole gap, or activate a ref badge in the open row; `Esc` returns to the timeline row, then closes it |
| `↑` `↓`, `Home` `End` | Move inside an open worktree, branch, or actions menu; `Esc` closes it |
| Right-click / `Shift+F10` | Right-click or activate a branch, remote-branch, tag, or stash badge for its actions; press `Shift+F10` on the branch control for branch actions, on a commit row for commit actions, or on a stash row for stash actions |
| `Enter`, `Esc` | Confirm or cancel a branch, remote-branch, tag, commit, or stash action dialog |
| `{` / `}` | Move to the previous / next tree row, skipping the hunk headers and lines of open diffs |
| `f` or double-click, `/` | Open the file under the cursor at that line; search the file names of this version |
| `Esc`, `⌘S`, `⌘Enter`, `⌘F` | In an open file: return to the changes; save; save and return; find and replace (`Ctrl` on Windows and Linux) |
| `T`, `/` | Tile the repositories or return to the timeline; search the open Repositories column (both commands can be bound in **Settings → Shortcuts**) |
| `Space`, `o` | In **All repositories**, expand or fold the burst or shared change under the cursor; open the selected row in its repository |
| `1`–`7`, `n`, `Esc` | While tiled, step to the next pointer of a state (`Shift` steps back), continue with `n`; `Esc` clears the step, then returns to the timeline |

Scrolling with the wheel or trackpad moves the cursor only when it would leave the view;
turn off **Keep cursor in view** in the **Rendering** menu to leave it where it is.
Clicking header buttons or switching back to the window keeps keyboard focus ready on the active timeline
or diff stop without interrupting active inputs or dialogs.

## Install

Requires DeepSeek Harness (Desktop or Web) with the right-Sidebar tab and navigation APIs, and `git` or `jj` on `PATH`.
Discovering and managing Jujutsu sibling workspaces requires **jj 0.47+** and recorded workspace paths.
The current workspace remains available for browsing without them.

Source builds link `@miorin/repo-atelier` from `../../packages/repo-atelier`
and `@miorin/dsh-atelier` from `../../packages/dsh-atelier`.
In a fresh checkout, follow [Atelier's build instructions](../../packages/dsh-atelier/README.md) first.
Run `pnpm install --frozen-lockfile` in the Repo Atelier package and then in the plugin directory.
Add the plugin directory using either of these methods.

- **In DSH:** Open **Plugins → Add plugin** and select the directory.
- **Via CLI:**
  ```sh
  dsh plugin --profile desktop add link:/path/to/dsh-repo-atelier
  ```
Restart DSH after adding. Disable or uninstall in **Plugins** at any time (restores Chat's default changed-files card).

## Development

Use Node.js 22.18 or a later release with native TypeScript stripping to run `test/*.test.mts`.

```sh
pnpm install --frozen-lockfile # install dependencies and build the artifacts
pnpm test                     # rebuild and run tests
pnpm run check                # tests, typecheck, artifact freshness, pinned type packages
pnpm pack --dry-run            # preview package contents
```

The plugin sources in `src/host/`, `src/lib/`, and `src/client/` adapt DSH to Repo Atelier.
Build tools live in `scripts/*.mts`.
Git ignores the generated `index.js`, `client.js`, `client.panel.js`, their source maps, `lib/`, and `scripts/*.mjs`.
The npm package includes both entries, `client.panel.js`, and `lib/`,
including the `lib/client/` modules used by Node tests.
Install dependencies before running `pnpm run check` on a fresh checkout.
Use `pnpm run build` to refresh the artifacts after editing the sources.
The build bundles [Atelier](../../packages/dsh-atelier/README.md) into `client.js`
for workspace tabs and sidebar navigation.
Both views use the same Repo Atelier panel in `client.panel.js`.
The page fetches it in the background and runs it the first time either view shows the panel.
The packaged plugin includes both libraries.
The client uses DSH's own UI controls when the host provides them.
Run `dsh plugin` lifecycle checks against a temporary `DSH_HOME` to keep your real profile untouched.
To check the panel in a running DSH Web, create the Git fixture with `node scripts/fixture.mts <dir>`
and follow the steps in [`TODO.md`](TODO.md).

Design: [`DESIGN.md`](DESIGN.md) · Implementation & limits: [`IMPLEMENTATION.md`](IMPLEMENTATION.md) · Changelog:
[`CHANGELOG.md`](CHANGELOG.md) · License: MIT ([`LICENSE`](LICENSE), [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md))
