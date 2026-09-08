import { spawn } from 'node:child_process';
const children=[spawn(process.execPath,['--watch','server/index.mjs'],{stdio:'inherit'}),spawn(process.execPath,['node_modules/vite/bin/vite.js'],{stdio:'inherit'})];
let stopping=false;function stop(){if(stopping)return;stopping=true;for(const c of children)c.kill();}
for(const c of children)c.on('exit',stop);process.on('SIGINT',stop);process.on('SIGTERM',stop);
