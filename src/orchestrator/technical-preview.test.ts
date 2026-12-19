import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {test} from 'node:test';
import {materializePreview} from './technical-preview.ts';
import {sha256} from '../skills/s01/input.ts';

test('Scratch preview cache rejects escape and redirected parent before rendering',()=>{
  const original=process.cwd();
  const workspace=mkdtempSync(join(tmpdir(),'preview-boundary-'));
  try {
    process.chdir(workspace);
    const motion={canvas:{width:16,height:16},fpsNumerator:30,fpsDenominator:1,evaluatedFrames:1};
    const props=JSON.stringify({motion});
    mkdirSync('output/input',{recursive:true});
    writeFileSync('output/input/render-props.json',props);
    for(const file of ['package-lock.json','src/index.ts','src/Root.tsx','src/skills/s04/MotionPreview.tsx',
      'src/skills/s04/engine.ts','src/skills/s05/engine.ts','src/typography/Typography.tsx',
      'src/typography/layout.ts','src/typography/education.ts','src/typography/visual-direction.ts',
      'src/skills/s04/educational-motion.ts']) {
      mkdirSync(dirname(file),{recursive:true});
      writeFileSync(file,'fixture');
    }
    const draft={reviewContent:{draftSha256:sha256(JSON.stringify(motion,null,2)+'\n')}};
    const pin={file:'input/spec.json',artifactSha256:'a'.repeat(64)};
    assert.throws(()=>materializePreview('s04',draft,pin,'../outside'),/remain under output/);
    assert.throws(()=>materializePreview('s04',draft,pin,'.'),/remain under output/);
    mkdirSync('outside');
    symlinkSync(join(workspace,'outside'),join(workspace,'output','redirect'),process.platform==='win32'?'junction':'dir');
    assert.throws(()=>materializePreview('s04',draft,pin,'redirect/cache'),/Redirected/);
  } finally {
    process.chdir(original);
    rmSync(workspace,{recursive:true,force:true});
  }
});
