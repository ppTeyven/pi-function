// Stage an isolated copy of the installed Pi Web 0.20.0 with the side-session source fix.
// The installed app and all user sessions/settings are left untouched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const app = path.resolve(process.argv[2] || path.join(process.env.APPDATA, 'npm/node_modules/@agegr/pi-web'));
const pkg = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
if (pkg.name !== '@agegr/pi-web' || pkg.version !== '0.20.0') throw new Error('Expected @agegr/pi-web@0.20.0. Patch the source instead for other builds.');

// Exact production counterparts of lib/rpc-manager.ts and lib/side-session.ts.
const edits = [
  ['6429.js',
    '(0,E.A9)(P,f.getBranch().flatMap(a=>"message"===a.type&&"system"===a.message.role?[a.message]:[]))',
    '(0,E.A9)(P,f.getBranch())'],
  ['402.js',
    'function n(a,b){let c=b.length>0?(0,e.getCurrentTools)(b).map(a=>a.name):void 0;return(a??c??q).filter(a=>p.includes(a))}',
    'function n(a,b){function r(a){let b=a.flatMap(a=>"message"===a.type&&"system"===a.message.role?[a.message]:[]);return b.length?(0,e.getCurrentTools)(b).map(a=>a.name):void 0}let d=(a??r(b)??q).filter(a=>p.includes(a));if(a?.length===0)return d;let g=b.findIndex(a=>"custom_message"===a.type&&a.customType===f._f),h=g>=0?r(b.slice(0,g)):void 0,j=["suggest_scenario","assemble_scenario"];return h&&j.every(a=>h.includes(a))?[...d,...j]:d}'],
];
const chunks = '.next/server/chunks';
const patched = edits.map(([name, before, after]) => {
  const relative = path.join(chunks, name);
  const original = fs.readFileSync(path.join(app, relative), 'utf8');
  if (original.split(before).length !== 2) throw new Error(`Build differs: expected exactly one original match in ${relative}`);
  return [relative, original.replace(before, after)];
});

const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-web-0.20-function-side-'));
try {
  for (const name of ['.next', 'public', 'next.config.ts', 'package.json']) {
    fs.cpSync(path.join(app, name), path.join(dest, name), { recursive: true });
  }
  fs.symlinkSync(path.join(app, 'node_modules'), path.join(dest, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const [relative, content] of patched) fs.writeFileSync(path.join(dest, relative), content);
  console.log(dest);
} catch (e) {
  fs.rmSync(dest, { recursive: true, force: true });
  throw e;
}
