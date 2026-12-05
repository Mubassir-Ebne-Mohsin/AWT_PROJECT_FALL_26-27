import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {bindQualificationReview} from './lib/pgcpu1-qualification-review-binding-v1.mjs';
// This CLI intentionally has no activation, preflight, build or measure command.
if(process.argv.length!==5||process.argv[2]!=='--verify-review')throw Error('READ_ONLY_REVIEW_MODE_REQUIRED');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const binding=bindQualificationReview({packetBytes:fs.readFileSync(path.resolve(root,process.argv[3])),expectedSha256:process.argv[4],readBytes:p=>fs.readFileSync(path.resolve(root,p))});
console.log(JSON.stringify({reviewVerified:binding.reviewVerified,packetSha256:binding.packetSha256,sourceAndDataPins:binding.inputs.length,cells:binding.cells.length,activationAllowed:false,attemptsConsumed:0,nativeExecuted:false,blockers:binding.blockers}));
