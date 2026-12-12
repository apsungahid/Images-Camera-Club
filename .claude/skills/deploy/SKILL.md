---
name: deploy
description: Put the club website's latest work live. Runs the tests, commits, pushes to this repository's main, then follows the GitHub Actions deploy until the live site serves the new version. Only for the Images Camera Club website, never the HRIS.
disable-model-invocation: true
---

# /deploy: put development updates on the live club website

`/deploy` takes the work in this folder to the live server. The user typing `/deploy` is the
go-ahead to commit and push to `main`; ask nothing more unless a step below says to stop.

How it reaches the server: a push to `main` starts `.github/workflows/deploy.yml` ("Test and
deploy"). Its `test` job runs `npm test`; its `deploy` job connects to the server as the
`photoclub` user and runs `/srv/photoclub/scripts/deploy.sh`, which pulls `main`, installs
packages, applies migrations on start and restarts **only** the `photoclub` service (port 3001).
The `deploy` job runs only when the repository variable `DEPLOY_ENABLED` is `true` and the
secrets `DEPLOY_HOST` and `DEPLOY_SSH_KEY` exist (docs/SERVER.md, section 4).

Never touch the Dual Crest HRIS (`/srv/hris`, port 3000, service `hris`, repository
`apsungahid/Soju-Framework`), and never SSH to the server yourself.

## Steps

Keep a task list with these steps. Stop at the first failure and say plainly what failed.

1. **Right repository.** `git remote get-url origin` must be
   `https://github.com/apsungahid/Images-Camera-Club(.git)` or
   `git@github.com:apsungahid/Images-Camera-Club(.git)`. Anything else: stop and say so.

2. **Up to date.** `git fetch origin`. If `origin/main` has commits this branch lacks, stop and
   say so; do not merge or rebase without the user.

3. **Tests.** `npm test`. Any failure: stop, show the failing tests, commit and push nothing.

4. **Commit.** If there are changes (`git status --short`):
   - Stage the work, but never `.env`, databases (`*.db`, `*.sqlite*`), `data/`, uploads or
     originals, or the `Claude outputs/` folder:
     `git add -A -- . ':!Claude outputs'`, then check `git diff --cached --name-only` for any of
     those and unstage them if present. Also scan the staged diff for the MapTiler key or other
     secrets copied from `.env`; if found, stop.
   - Write a commit message in the repository's usual style: a plain summary line, then short
     sections saying what changed for members, guests and administrators. End it with the
     attribution line the session asks for.
   - If nothing changed and nothing is unpushed, say there is nothing new to deploy and stop.

5. **Push.** `git push origin HEAD:main`. Note the pushed commit's full id.

6. **Follow the GitHub deploy.** The repository is public, so the Actions API needs no sign-in.
   Run this in the background (it waits up to 15 minutes) with the pushed commit id as `SHA`:

   ```bash
   SHA=<commit id>
   API=https://api.github.com/repos/apsungahid/Images-Camera-Club/actions
   for i in $(seq 1 90); do
     RUN=$(curl -s "$API/runs?head_sha=$SHA&per_page=1" | python -c "import json,sys;r=json.load(sys.stdin)['workflow_runs'];print(r[0]['id'] if r and r[0]['status']=='completed' else '')")
     [ -n "$RUN" ] && break; sleep 10
   done
   [ -z "$RUN" ] && { echo "Still running after 15 minutes"; exit 1; }
   curl -s "$API/runs/$RUN/jobs" | python -c "import json,sys;[print(j['name'],j['conclusion'],j['html_url']) for j in json.load(sys.stdin)['jobs']]"
   ```

   Then report by job result:
   - `test failure`: GitHub's tests failed, so nothing went live. Give the job link.
   - `deploy success`: go to step 7.
   - `deploy failure`: the server update failed. Give the job link; the old version is still
     running, or the service failed to restart, in which case the log is at the end of the job.
   - `deploy skipped`: automatic deploys are switched off. Nothing went live. Tell the user to run,
     in the **server's** terminal (not PowerShell on their PC):
     `sudo -u photoclub bash /srv/photoclub/scripts/deploy.sh`
     and that the section "Switching on automatic deploys" below makes `/deploy` do it alone.

7. **Check the live site.** For each live address (now `https://icc.dualcrest.com`, later also
   `https://www.imagescameraclub.com` once it points at the server), confirm the home page answers
   200 and that its stylesheet address carries the same fingerprint as the local file:

   ```bash
   LOCAL=$(node -e "console.log(require('crypto').createHash('sha1').update(require('fs').readFileSync('public/css/site.css')).digest('hex').slice(0,10))")
   curl -s https://icc.dualcrest.com/ | grep -o 'site.css?v=[0-9a-f]*'   # should end in $LOCAL
   ```

   Same fingerprint: the new version is live. Different: the server is still on an older version;
   say so.

8. **Report** in a few lines: the commit, what went live, the job links, and anything the server
   still needs by hand (for example a new `.env` setting the update relies on).

## Switching on automatic deploys (one time, done by the user)

Until this is done, step 6 reports `deploy skipped`.

1. In the server's terminal, make a key that may log in as `photoclub` only, and print it:
   ```bash
   sudo -u photoclub test -f /home/photoclub/.ssh/github_actions || sudo -u photoclub ssh-keygen -t ed25519 -N '' -C "github-actions-photoclub" -f /home/photoclub/.ssh/github_actions
   sudo -u photoclub bash -c 'grep -qf ~/.ssh/github_actions.pub ~/.ssh/authorized_keys 2>/dev/null || cat ~/.ssh/github_actions.pub >> ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys'
   sudo cat /home/photoclub/.ssh/github_actions
   ```
2. On GitHub, in `apsungahid/Images-Camera-Club` › Settings › Secrets and variables › Actions:
   - Secret `DEPLOY_HOST`: the server's IP address.
   - Secret `DEPLOY_SSH_KEY`: the whole private key printed above, including the BEGIN and END lines.
   - Variables tab › variable `DEPLOY_ENABLED` = `true`.

The private key goes only into the GitHub secret: never into chat, the repository or a file here.
