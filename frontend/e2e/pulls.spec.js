import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import server from '../../backend/server.js'
import storage from '../../backend/config/db.js'
import git from '../../backend/git.js'
import requests from '../../backend/git-pulls.js'

// The desktop session and local Git are real. Replace only the GitHub transport
// in this isolated test process. No account, credentials or network writes.
test('personal desktop session creates, reviews, invites and merges with explicit confirmation', async ({page}) => {
  test.setTimeout(115000)
  page.setDefaultTimeout(18000)
  const desktopKey = randomUUID()
  const db = storage.sqliteStore(':memory:')
  const hub = server.createHub({db,desktopKey})
  const original = requests.pulls
  const execute = git.execute
  const writes = []
  let dir
  let merged = false
  let reviewed = false
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  const button = name => page.getByRole('button',{name,exact:true})
  const panel = page.getByRole('dialog',{name:'Source control'})
  const ready = async () => expect(button('Refresh Git')).toBeEnabled({timeout:25000})
  const accept = () => page.once('dialog',d=>d.accept())
  git.execute = opts => {
    dir = path.join(db.engineFile()+'.synvora-git',opts.id)
    return execute(opts)
  }
  requests.pulls = opts => original(opts, async (endpoint,{method,payload}) => {
    if (endpoint==='user') return {login:'mira'}
    if (method!=='GET') {
      writes.push({endpoint,payload})
      if (endpoint.endsWith('/merge')) merged=true
      if (endpoint.endsWith('/reviews')) reviewed=true
      return {number:7,merged}
    }
    if (endpoint.includes('/git/ref/heads/')) return {object:{sha:opts.state.head}}
    if (endpoint.includes('state=open')) return []
    if (endpoint.endsWith('/7')) return {number:7,title:'Navigation',user:{login:'sam'},state:'open',merged,
      head:{ref:'main',sha:opts.state.head},base:{ref:'stable',sha:opts.state.head},changed_files:1}
    if (endpoint.includes('/files?')) return [{filename:'nav.js',patch:'@@ -1 +1 @@\n-home\n+dashboard',additions:1,deletions:1}]
    if (endpoint.includes('/reviews?')) return reviewed ? [{user:{login:'mira'},body:'Keyboard works',state:'APPROVED',commit_id:opts.state.head}] : []
    throw new Error('Unexpected endpoint')
  })
  try {
    hub.server.listen(0,'127.0.0.1')
    await once(hub.server,'listening')
    const url = 'http://127.0.0.1:'+hub.server.address().port
    await page.context().addCookies([{name:'synvoraDesktop',value:desktopKey,url}])
    expect((await page.request.post(url+'/api/personal')).ok()).toBeTruthy()
    await page.goto(url)
    await page.getByLabel('Workspace name').fill('Sample project')
    await button('Create workspace').click()
    await button('Git').click()
    await button('Initialize Git').click()
    await panel.getByLabel('Include main.js').check()
    await panel.getByLabel('Commit message').fill('Initial commit')
    await button('Commit selected').click()
    await expect(panel.getByText('All saved files committed')).toBeVisible({timeout:25000})
    for (const name of ['main','stable'])
      execFileSync('git',['update-ref','refs/remotes/origin/'+name,'HEAD'],{cwd:dir,windowsHide:true})
    await button('GitHub').click()
    await panel.getByLabel('Existing GitHub repository').fill('synvora-test/fixture')
    accept()
    await button('Link GitHub repository').click()
    await ready()
    await button('Pull requests').click()
    await panel.getByLabel(/Use GitHub CLI/).check()
    await button('Load pull requests').click()
    await button('New pull request').click()
    await panel.getByLabel('Title').fill('Navigation')
    await panel.getByLabel('Description').fill('New links')
    page.once('dialog',d=>d.dismiss())
    await button('Create pull request').click()
    expect(writes).toHaveLength(0)
    accept()
    await button('Create pull request').click()
    await expect(panel.getByLabel('Line differences')).toContainText('+dashboard',{timeout:18000})
    page.once('dialog',d=>d.dismiss())
    await button('Share patch with team').click()
    await expect(panel.getByText('Team feedback · 0')).toHaveCount(0)
    accept()
    await button('Share patch with team').click()
    await expect(panel.getByText('Team feedback · 0')).toBeVisible({timeout:18000})
    expect(writes).toHaveLength(1)
    await panel.getByLabel('Review decision').selectOption('APPROVE')
    await panel.getByLabel('Review summary').fill('Keyboard works')
    accept()
    await button('Submit review').click()
    await expect(panel.getByText('Keyboard works')).toBeVisible({timeout:18000})
    await ready()
    await panel.getByLabel('GitHub reviewer').fill('jo')
    accept()
    await button('Request review').click()
    await expect(panel).toContainText('Requested a review from @jo.',{timeout:18000})
    await ready()
    await panel.getByText('Merge on GitHub',{exact:true}).click()
    accept()
    await button('Create merge commit on GitHub').click()
    await expect(panel).toContainText('Merged #7 on GitHub.',{timeout:18000})
    await ready()
    await expect(button('Submit review')).toHaveCount(0)
    expect(writes.map(row=>row.endpoint)).toEqual(['','/7/reviews','/7/requested_reviewers','/7/merge'].map(s=>'repos/synvora-test/fixture/pulls'+s))
    expect(errors).toEqual([])
  } finally {
    git.execute = execute
    requests.pulls = original
    await page.close()
    // A browser may leave a speculative connection with no HTTP request.
    const closing = hub.close()
    hub.server.closeAllConnections()
    await closing
  }
})
