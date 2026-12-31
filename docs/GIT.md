# Git and GitHub in Synvora

Use **Git** in a workspace you own to record changes locally. Use **Clone from GitHub** on the dashboard to open an existing repository in a new workspace. Neither workflow requires a subscription or a Synvora cloud account.

## Set up the host

Install [Git](https://git-scm.com/downloads) on the computer that hosts the workspace. For Windows, include [Git Credential Manager](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/configuration.md) if you want private GitHub access or push. Restart Synvora after installation. The Windows package does not bundle Git. The browser app runs Git on its backend host. Remote teammates do not need Git to edit shared files.

| Operation | Workspace owner in browser or desktop | Continue on this device on Windows |
| --- | --- | --- |
| Local commits, diffs and branches | Yes | Yes |
| Clone and fetch public GitHub repositories | Yes | Yes |
| Private GitHub clone and fetch | No | With Git Credential Manager |
| Push a branch to GitHub | No | With confirmation and write access |
| Browse public pull requests | Yes | Yes |
| Private pull requests, publishing, reviews and merge | No | With signed-in GitHub CLI and repository permissions |
| Share a local branch board | Yes | Yes |

Members and guests may edit according to their workspace roles. Only the owner controls the repository. Every participant sees the active workspace files.

## Try a local branch

1. Open a workspace, save your edits and choose **Git → Initialize Git**. This creates an empty local repository on `main`.
2. Click a file to compare its saved text with the last commit. Green lines show additions and red lines show removals. The two number columns refer to the old and new files. A renamed path appears as a deletion plus an addition. Preview stops after 2,500 patch lines.
3. Select the files to commit. Expand **Commit as** to set the author name and email. Synvora defaults to a generic author. Check for secrets in every selected file. Enter a message and choose **Commit selected**. The whole selected file goes into the commit. Unselected changes remain in the workspace.
4. Open **Branches**, enter `feature/greeting` and choose **Create and switch**. Edit a file, save it and commit the change. **Commits** lists the latest 15 commits on the active branch.
5. Return to **Branches** and switch to `main` to see the original code. Choose **Compare** next to `feature/greeting`, inspect **Merge preview** and select **Fast-forward** to update main. Once merged, you can delete the local feature branch. This does not delete a GitHub branch.

Before switching or merging, save all drafts, commit active file changes, close other workspace sessions and leave Co-edit. Branch changes apply to the whole workspace. Synvora takes a safety copy in History and preserves database contents, permissions and the archive. Each branch contains files, so empty folders may disappear when switching. Restoring a Synvora checkpoint changes the workspace without moving Git history. Review the resulting differences before committing.

## Work with GitHub

1. Choose **Clone from GitHub** on the dashboard. Try `octocat/Spoon-Knife` for a small public example. Enter an optional name, then choose **Clone repository**. Use only a repository you trust.
2. For a local project, create an empty repository on GitHub, then choose **Git → GitHub → Link GitHub repository**. Verify the address first. This beta supports one fixed destination per workspace. Linking sends no files. Clone repositories with existing content into a new workspace instead.
3. For a private repository or push, sign in through **Continue on this device** in the desktop app. Select **Use Git Credential Manager** for the operation. Complete the GitHub browser sign-in if prompted. Do not put an access token or password in the URL, source files or commit messages.
4. Choose **Fetch** to update the list of remote branches. Ahead and behind counts compare the current local branch against its last fetched counterpart. Under **Branches**, switch to a remote-only branch to create a local copy.
5. **Pull fetched** advances the active branch to the previously fetched commit if it is a clean fast-forward. To publish, review committed history, destination and permissions. Choose **Push branch** and confirm the branch and commit. A push can trigger GitHub workflows. Check your own GitHub workflow billing and limits before publishing.
6. If histories diverge, choose **Compare and merge fetched branch** after fetching. Review and merge locally, then push separately when ready. You can also push another branch and open a GitHub pull request. Synvora does not force-push. If a push times out, fetch and check the remote before trying again.

## Review GitHub pull requests

1. Link or clone a repository. Select **Git → Pull requests → Load pull requests**. Public browsing works with no login. Loading sends the repository name to GitHub. Use **Next page** for more open requests, or enter a number to find a specific request, including a closed one.
2. Select a request to see the author, source and base branches, commit ID, changed files, line differences, requested reviewers and review summaries. The comparison doesn't check out or run the contribution. Use **Copy link** to open it in your browser for full threads, CI and repository rules.
3. For private repositories and publishing, install [GitHub CLI](https://cli.github.com/) separately on the Windows host. Run `gh auth login --hostname github.com --web` in PowerShell, then `gh auth status`. Restart Synvora, choose **Continue on this device**, enable **Use GitHub CLI** and load requests. Verify the displayed account before publishing. Git Credential Manager still handles Git fetch and push. The CLI login can be a different account.
4. To propose a change, **Fetch** in the GitHub tab, commit and push your working branch, then choose **New pull request**. Select another fetched base branch in the same repository, add a title and description and optionally choose a draft. Check the destination before confirming. Synvora checks both remote branch tips before sending the request. GitHub creates it from branch names, so check the result if another push happens at the same time.
5. Enter a GitHub username to **Request review**. To review another person's contribution, choose **Comment**, **Approve** or **Request changes**. Add a summary, check the commit and select **Submit review**. Authors can comment on their own requests. A GitHub review refers to the displayed head commit. If either branch changes, reload and review again.
6. Check the complete conversation, checks and merge policy on GitHub. If appropriate, expand **Merge on GitHub** and confirm the merge commit. Synvora sends the reviewed head SHA to GitHub and uses the signed-in account's permissions. Check the base branch again after concurrent changes. A remote merge leaves the local project untouched. Fetch, switch and pull when ready.

### Review a GitHub patch with workspace editors

1. Select **Git → Pull requests**, open a request and select a changed file. Read the patch carefully. It may include private source or deleted lines.
2. Choose **Share patch with team**. This replaces the current board and clears its feedback. Confirm only when every current and joining workspace editor, including invited editors, may see this patch. Teammates do not need GitHub access. Viewers cannot join the board.
3. Synvora checks the base and head against GitHub again and verifies the selected patch. A changed or incomplete patch cannot be shared. The board includes the path, pull request number, commit IDs and patch. It also identifies the local branch that will be used for any branch proposals.
4. Editors use **Branch board** to respond. The owner can stay on the selected file to see **Team feedback** or open **Git → Team** to manage proposals. A proposal starts at the local branch tip, even if GitHub has a different commit. If new commits arrive, reload the request and share the updated file again.
5. Local feedback never posts to GitHub. To submit a GitHub review, write a separate summary and confirm the account and destination. Ending the board removes its temporary notes.

### GitHub limits

- Public reads use GitHub's API allowance. Signed access uses the active github.com account in GitHub CLI. Synvora doesn't need a paid API or a server. Check your repository workflow settings, quotas and billing before publishing. GitHub may send notifications or run workflows. Missing permission, a protected branch or a rate limit can prevent an action.
- The list shows 20 open requests per page. Detail shows the first 100 files and first 100 review summaries. Summaries display up to 1,600 characters each. Text patches have a 64,000-character limit per file and 240,000 characters in total. API responses larger than 4 MiB are rejected. Check large, binary, renamed or incomplete changes on GitHub. Use GitHub for inline conversations, fork-based creation, squash or rebase merges and marking drafts ready.
- Reviews are submitted as summaries. Synvora does not store unsent forms across closing, refreshing or switching tabs. If GitHub doesn't confirm a write, check the remote result before retrying.

## Run a team branch board

An owner can collect feedback and create local branches with no GitHub account. Editors can participate over the same workspace connection. Viewers are excluded.

1. Commit the project. Choose **Git → Team → Start branch board** to collect branch proposals. To include code, instead select **Git → Branches → Compare → Branch differences**, choose one supported changed text file and select **Share diff with team**. Review the visible lines for sensitive data. Sharing replaces any previous board.
2. The owner returns to **Git → Team**. Editors use **Branch board** from the workspace toolbar. They can review the shared snapshot, comment, approve or request changes and suggest a branch name with a reason. Feedback is advisory and stays on the board. It never approves a GitHub pull request.
3. As owner, choose **Create branch** or **Decline**. Accepted branches start at the active commit shown on the board. Synvora leaves the active branch and shared files unchanged. After everyone saves work and leaves, the owner can switch to a new branch in **Branches**.
4. End the board when finished. All current and joining editors see the snapshot, branch labels, commit IDs, participants' workspace identities and discussion. The snapshot stays fixed if a remote branch advances. Share a fresh diff to update it. The board clears on replacement, a local commit or branch change, or when the last owner disconnects. Save important feedback elsewhere first.

Each board supports one complete text diff up to 80 KB and 2,500 lines, 20 proposals and 40 feedback entries. Editors cannot fetch, push, change branches or browse private Git history through the board. The host and guests should use the same version.

## Compare branches and resolve conflicts

Use a current Git installation supporting `git merge-tree --write-tree`. This workflow was tested with Git 2.47.1 for Windows. Only the workspace owner can compare or merge. To work offline, use local branches or a previously fetched GitHub branch.

1. Save and commit your work. Under **Git → Branches**, choose **Compare** next to the incoming branch. The current branch is on the left of the arrow. For a GitHub branch, choose **Fetch** first to include recent pushes. If both a local and remote copy exist, review the label carefully.
2. **Branch differences** compares the two committed snapshots. **Merge preview** shows what Git proposes to change on the current branch. Red lines are removed, green lines are added. An unsupported file stays outside the editor but may change in the repository. Review it separately before confirming.
3. For each conflicting file, compare **Current** and **Incoming**. Expand **Common ancestor** for the original. Choosing one side selects the entire file, including that side’s other changes. For a deletion, choose whether to keep the remaining version or accept deletion.
4. To combine text, select **Edit result**. Git supplies a starting draft. Remove conflict markers, check every line and keep the result within 64,000 characters. Custom resolutions together must fit a serialized 480 KB request. Choices stay in this review until you finish or leave. Closing the window or disconnecting loses unfinished choices.
5. Once all conflicts are resolved, check the merge message and author, then choose **Create merge commit**. If the current branch has no unique commits, choose **Fast-forward** instead. After confirmation Synvora saves a safety copy in History and updates the project locally. A divergent merge creates a commit with both original commits as parents. Push separately if you want to share it.
6. If either branch tip or the saved project changes, refresh and compare again. Conflicts involving binary files, complex renames, paths outside the editor or file modes require external Git review. Resolve unrelated histories and cases with more than one merge base outside Synvora.

## Ignore generated files

Git checks new workspace files against the current commit’s root and nested `.gitignore` files. For local projects and additional patterns, use **Git → Ignore**. Enter one pattern per line, then select **Save ignore rules**. For example, these rules ignore generated CSV reports except for a sample.

```gitignore
reports/*.csv
!reports/sample.csv
```

Local rules are specific to that workspace and host. They do not change or publish a repository’s `.gitignore`. Repository rules take priority over local rules. The Ignore tab lists excluded workspace files. Tracked files stay tracked even when a pattern matches them. Do not put passwords or tokens in a project. Ignore rules do not restrict teammate access or remove files from exports.

A branch switch or merge carries ignored files forward. Synvora stops if an incoming path would overwrite one. Move the file first, then review again. If the new branch has different ignore rules, a preserved file can appear under Changes. Local rules allow up to 8,192 characters. Relevant repository ignore files must be UTF-8 and fit within 1 MiB in total.

## Files, storage and limits

- The editor supports up to 100 files and folders including archived entries, 512 KB of total saved text and 64,000 characters per file. See [project files](PROJECTS.md). A branch needs at least one supported UTF-8 file. Choose small repositories with at most 5,000 tracked entries. Fetch monitors packed history against a 128 MiB threshold.
- Supported source files are imported from Git objects. Hidden paths, unsupported formats, symlinks, submodules and binary assets stay outside the editor. Such entries remain part of the Git history, including on push. No submodule checkout or Git LFS download is performed.
- Commits include explicitly selected saved files and deletions. Ignore rules apply to untracked files. Review your selection for secrets. Git file filters do not run in this workflow. Drafts, archived contents, project databases, database logins and chat are excluded. Archiving a tracked file proposes its deletion. Purging a file in Synvora does not erase older Git commits.
- Owner actions use the Git executable directly. Only GitHub HTTPS destinations are accepted. SSH URLs, local clone paths, arbitrary server URLs and embedded credentials are unsupported.
- A private bare repository for each workspace lives beside the host library under `<library>.synvora-git/<workspace-id>`. Keep this folder private. Synvora project exports and library backup files contain no Git objects. With the app stopped, back up the matching Git directory separately or push reviewed commits to a repository you control. An imported library copy starts without linked Git history.
- If the project changes during review, use **Refresh Git** before selecting files again. A busy error means another Git action is running. For a failed branch operation, compare **Changes** and **History** before continuing.

## Verification

`npm test` exercises real Git commits and local repository transfers with disposable data. `npm run e2e` tests the editor controls. The separate, optional online check `node scripts/verify-github.cjs` reads the public GitHub example in a temporary browser profile. Pass the path to an unpacked Synvora executable to run it in the desktop app. It never signs in or pushes.
