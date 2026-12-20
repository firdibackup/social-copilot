// pm2 on the VPS: `pm2 start ecosystem.config.cjs && pm2 save`.
// Node runs directly, without npm and sh between, so pm2's stop signal reaches the worker and the priority survives
// restarts: nice 10 lets the database and the site's API on the same small server go first.
module.exports = {
  apps: [{
    name: 'sigap-worker',
    cwd: __dirname,
    script: '/usr/bin/nice',
    interpreter: 'none',
    args: '-n 10 node --conditions=react-server --env-file-if-exists=.env.local --import tsx src/worker/index.ts',
    // The jobs in hand are finished first (an image takes about 40 to 70 seconds), then the worker exits by itself.
    kill_timeout: 120000,
    // Signal only the worker: its esbuild helper must live until the last job is done.
    treekill: false,
  }],
}
